import { createHash, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { buildDymodArchive } from '@daoyuan/rules/dymod-archive';
import { createDymodTestBuild } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import { dymodManifestPayloadSourceSchemaV1, dymodManifestPayloadSourceSchemaV2, type DymodManifestWire } from '@daoyuan/domain/dymod/manifest-wire';
import { readVerifiedPublicationArtifact } from '@daoyuan/publication/server/verified-build-content';
import { createEd25519DymodManifestSigner, createEd25519DymodManifestVerifier } from '@daoyuan/domain/dymod/signing';
import { compileDymodContent } from '@daoyuan/domain/dymod/compiler';
import { writeDymodArchiveContainer } from '@daoyuan/domain/dymod/archive';
import type { WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { createTestTextPatch, createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';
import { materializeSubmissionContent } from '@daoyuan/domain/submission/materialize';
import { createStoredSubmissionContent } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { submissionContentDataSchema } from '@daoyuan/domain/submission/content';
import type { PublicationArtifactContent } from '@daoyuan/publication/server/verified-build-content';

function evidence(manifest: DymodManifestWire, bytes: Uint8Array) {
  const text = canonicalizeJson(manifest);
  return {
    verification: 'hostile_reader_verified' as const,
    artifact: { sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.byteLength },
    signedManifest: {
      manifest, sha256: createHash('sha256').update(text).digest('hex'), byteLength: Buffer.byteLength(text),
      signature: { algorithm: 'Ed25519' as const, keyId: manifest.signature.keyId, trustDomain: 'preview' as const },
    },
  };
}

/** The native body of an added entry. */
function addedContent(entry: PublicationArtifactContent['entries'][string] | undefined) {
  if (entry?.operation !== 'add') throw new Error('Expected an added entry');
  return entry.content;
}

/**
 * Compiles, signs and writes a replacement artifact with one addition
 * and one replacement of a built-in entry, without the Rules closure.
 */
async function replacementArtifact(
  field: 'patch' | 'textPatch' | 'script',
  { type: addedKind, ...settings }: { type: WorkshopEntityEntryKind } & Pick<WorkshopEntryContent<'worldbook'>, 'mvuScope'> = {
    type: 'worldbook',
  },
) {
  const additionId = 'entry_01890d57-02d8-7cc1-98a1-123456789b01';
  const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789b02';
  const type = field === 'script' ? 'script' : 'worldbook';
  const target = { packageId: 'daoyuan.core', entryId: `daoyuan.${type}.snow_mountain` };
  const edits = field === 'textPatch' ? { textPatch: createTestTextPatch('5.6.0') } : { patch: field === 'script'
    ? [{ op: 'test', path: '/enabled', value: true }, { op: 'replace', path: '/content', value: 'render();' }]
    : [{ op: 'replace', path: '/worldbook/content', value: 'Snow falls on the mountain.' }] };
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const { content, store } = createStoredSubmissionContent(submissionContentDataSchema.parse({
    contentVersion: dymodTestContentVersion,
    package: { type: 'mod', id: `mod:${publisherId}.snow`, name: `${publisherId}.snow`, version: '1.0.0', displayName: 'Snow', publisherId },
    summary: 'Snow package',
    tags: ['story'],
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    openingPresets: {},
    entries: {
      [additionId]: {
        type: addedKind,
        operation: 'add',
        content: { displayName: 'Snow', worldbook: createDymodTestWorldbook(), images: [], ...settings },
      },
      [replacementId]: { type, operation: 'replace', target, ...edits },
    },
    ordering: { worldbookOrder: [additionId], regexOrder: [], styleOrder: [], openingPresetOrder: [], scriptOrder: [] },
    readme: null,
    styles: {},
    assets: {},
  }));
  const compiled = compileDymodContent({
    submissionContent: await materializeSubmissionContent(content, store.resolver),
    verifiedPublicBlobs: [],
  });
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const keyId = 'workshop-preview-2026-01';
  const manifest = createEd25519DymodManifestSigner({ trustDomain: 'preview', keyId, privateKey }).sign({
    schemaVersion: compiled.manifestVersion,
    payload: {
      ...compiled.manifestPayloadSource,
      files: compiled.files.map(({ path, bytes }) => ({
        path, sha256: createHash('sha256').update(bytes).digest('hex'), byteLength: bytes.byteLength,
      })),
    },
  } as Parameters<ReturnType<typeof createEd25519DymodManifestSigner>['sign']>[0]);
  const bytes = await writeDymodArchiveContainer([
    { path: 'manifest.json', bytes: new TextEncoder().encode(canonicalizeJson(manifest)) },
    ...compiled.files.map(({ path, bytes: body }) => ({ path, bytes: body })),
  ]);
  const verifier = createEd25519DymodManifestVerifier({ trustDomain: 'preview', keyIds: [keyId], getPublicKey: () => publicKey });
  return { additionId, replacementId, type, target, edits, manifest, bytes, verifier };
}

describe('verified publication build content', () => {
  it.each(['patch', 'textPatch', 'script'] as const)('reads a signed EC 4 %s beside an addition', async field => {
    const artifact = await replacementArtifact(field);
    expect(artifact.manifest.payload).toMatchObject({ contentVersion: 4 });
    const content = readVerifiedPublicationArtifact(artifact.bytes, evidence(artifact.manifest, artifact.bytes), artifact.verifier);
    expect(content.entries[artifact.replacementId]).toEqual({
      type: artifact.type, operation: 'replace', target: artifact.target, ...artifact.edits,
    });
    expect(content.entries[artifact.additionId]).toMatchObject({ type: 'worldbook', operation: 'add', defaultEnabled: true });
  });

  it.each([
    ['worldbook', 'update'],
    ['character', 'plot'],
  ] as const)('preserves the %s MVU scope separately from the name in a signed mixed release', async (type, mvuScope) => {
    const artifact = await replacementArtifact('patch', { type, mvuScope });
    expect(artifact.manifest.payload).toMatchObject({ contentVersion: 5 });
    const content = readVerifiedPublicationArtifact(artifact.bytes, evidence(artifact.manifest, artifact.bytes), artifact.verifier);
    expect(content.entries[artifact.additionId]).toMatchObject({
      type, operation: 'add', content: { displayName: 'Snow', mvuScope },
    });
  });

  it('reads the original signed files without compiling the source again', async () => {
    const fixture = createDymodTestBuild({ assetCount: 1 });
    const built = await buildDymodArchive(fixture.input, fixture.options);
    const bytes = built.artifactBytes;
    const content = readVerifiedPublicationArtifact(bytes, evidence(built.manifest, bytes), fixture.options.signatureVerifier);
    expect(Object.keys(content.entries)).toEqual(Object.keys(built.manifest.payload.entries));
    const file = fixture.input.files.find(file => file.path.startsWith('worldbooks/'))!;
    expect(addedContent(Object.values(content.entries)[0])).toEqual(JSON.parse(new TextDecoder().decode(file.bytes)));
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
    expect(addedContent(Object.values(content.entries)[0])).toEqual(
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
