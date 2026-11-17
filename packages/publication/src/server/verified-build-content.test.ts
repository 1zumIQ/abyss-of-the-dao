import { createHash, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { createDymodTestBuild } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { dymodManifestPayloadSourceSchemaV1, dymodManifestPayloadSourceSchemaV2, type DymodManifestWire } from '@daoyuan/domain/dymod/manifest-wire';
import { readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';
import { createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';

function evidence(manifest: DymodManifestWire, bytes: Uint8Array) {
  const text = requireCanonicalJson(manifest);
  return {
    verification: 'hostile_reader_verified' as const,
    artifact: { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.byteLength },
    signedManifest: {
      manifest, sha256: createHash('sha256').update(text).digest('hex'), byteLength: Buffer.byteLength(text),
      signature: { algorithm: 'Ed25519' as const, keyId: manifest.signature.keyId, trustDomain: 'preview' as const },
    },
  };
}

describe('verified publication build content', () => {
  it('reads the original signed files without compiling the source again', async () => {
    const fixture = createDymodTestBuild({ assetCount: 1 });
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const bytes = built.artifactBytes;
    const content = readVerifiedPublicationArtifact(bytes, evidence(built.manifest, bytes), fixture.options.signatureVerifier);
    expect(Object.keys(content.entries)).toEqual(Object.keys(built.manifest.payload.entries));
    const file = fixture.input.files.find(file => file.path.startsWith('worldbooks/'))!;
    expect(Object.values(content.entries)[0]!.content).toEqual(JSON.parse(new TextDecoder().decode(file.bytes)));
    expect(content.readme).toContain(fixture.input.manifestPayloadSource.blobs[0]!.url);
  });

  it.each([1, 2] as const)('retains the exact signed v%s artifact content', async version => {
    const fixture = createDymodTestBuild();
    const { contentVersion: _tag, openingPresets, ordering, ...source } = fixture.input.manifestPayloadSource;
    const { scriptOrder: _scripts, openingPresetOrder, ...historicalOrder } = ordering;
    const input = version === 1
      ? { manifestVersion: 1 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV1.parse({ ...source, ordering: historicalOrder }), files: fixture.input.files }
      : { manifestVersion: 2 as const, manifestPayloadSource: dymodManifestPayloadSourceSchemaV2.parse({ ...source, openingPresets, ordering: { ...historicalOrder, openingPresetOrder } }), files: fixture.input.files };
    const built = await buildDymodArchive(input, fixture.options);
    const bytes = built.artifactBytes;
    const content = readVerifiedPublicationArtifact(bytes, evidence(built.manifest, bytes), fixture.options.signatureVerifier);
    expect(Object.keys(content.entries)).toEqual(Object.keys(built.manifest.payload.entries));
    expect(Object.values(content.entries)[0]!.content).toEqual(
      JSON.parse(new TextDecoder().decode(fixture.input.files[0]!.bytes)),
    );
    expect(built.manifest.schemaVersion).toBe(version);
  });

  it('rejects changed artifact bytes before interpreting the frozen build', async () => {
    const fixture = createDymodTestBuild();
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const bytes = built.artifactBytes;
    const build = evidence(built.manifest, bytes);
    bytes[bytes.length - 1] ^= 1;
    expect(() => readVerifiedPublicationArtifact(bytes, build, fixture.options.signatureVerifier))
      .toThrow(expect.objectContaining({ code: 'PUBLICATION_ARTIFACT_INPUT_INVALID' }));
  });

  it('requires the embedded signed manifest, even if an artifact hash is substituted', async () => {
    const fixture = createDymodTestBuild();
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const bytes = built.artifactBytes;
    const build = evidence(built.manifest, bytes);
    const different = await buildDymodArchive(createDymodTestBuild({ assetCount: 1 }).input, fixture.options);
    expect(() => readVerifiedPublicationArtifact(different.artifactBytes, {
      ...build, artifact: { sha256: different.artifactSha256, byteLength: different.artifactBytes.byteLength },
    }, fixture.options.signatureVerifier)).toThrow(expect.objectContaining({ code: 'PUBLICATION_ARTIFACT_INPUT_INVALID' }));
  });

  it('rejects a real signature against the wrong trusted public key', async () => {
    const fixture = createDymodTestBuild();
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const bytes = built.artifactBytes;
    const { publicKey } = generateKeyPairSync('ed25519');
    const keyId = built.manifest.signature.keyId;
    const verifier = createEd25519DymodManifestVerifier({
      trustDomain: 'preview', keyIds: [keyId], getPublicKey: () => publicKey,
    });
    const build = evidence(built.manifest, bytes);
    expect(() => readVerifiedPublicationArtifact(bytes, build, fixture.options.signatureVerifier)).not.toThrow();
    expect(() => readVerifiedPublicationArtifact(bytes, build, verifier))
      .toThrow(expect.objectContaining({ code: 'PUBLICATION_ARTIFACT_INPUT_INVALID' }));
  });
});
