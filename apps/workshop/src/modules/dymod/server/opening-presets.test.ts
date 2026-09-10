import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { workshopDymodManifestSchemaV1, workshopDymodManifestSchemaV2, workshopReleaseDocumentSchemaV2 } from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';
import { createBlankAuthoringDraft } from '@/modules/authoring/domain/blank-draft';
import { updateDraftBasic } from '@/modules/authoring/domain/section-mutations';
import { authoringDraftCodec, authoringDraftEnvelopeSchemaV1 } from '@/modules/content/domain/draft';
import { encodeAuthoringDraftForStorage, decodeAuthoringDraftFromStorage } from '@/modules/content/server/draft-storage';
import { projectAuthoringDraftToSubmissionContent, submissionContentCodec } from '@/modules/validation/domain/submission-content';
import { createDymodTestBuild } from '../../../../tooling/testing/dymod-archive-fixtures';
import { compileDymodContent, type CompileDymodContentInput } from './content-compiler';
import { buildDymodArchive } from './archive-builder';
import { readDymodArchive } from './archive-reader';
import { createDymodProtectedSignatureBytesV1, createEd25519DymodManifestVerifier } from './signing';
import { requireSignedCompiledDymodContent } from './signed-output-closure';
import { DYMOD_CONTENT_COMPILER_PROFILE_V1, DYMOD_CONTENT_COMPILER_PROFILE_V2 } from '@/modules/dymod/domain';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab4';
const preset = { displayName: '山中起步', scope: 'partial' as const, values: { protagonist: { fortunes: [{ name: '山中人', description: '熟悉山林' }] } } };
function draft() {
  return { ...createBlankAuthoringDraft('山中人'), summary: '山中人的开局预设', openingPresets: { [entryId]: preset }, ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [], openingPresetOrder: [entryId] } };
}
function projected() {
  const fixture = createDymodTestBuild();
  const content = projectAuthoringDraftToSubmissionContent({ packageId: fixture.packageIdentity.id, packageType: fixture.packageIdentity.type, baseReleaseId: null, draft: authoringDraftCodec.encode(draft()), assetSources: {} });
  if (!content.success) throw new Error(JSON.stringify(content.issues));
  return { fixture: { ...fixture, options: { ...fixture.options, verificationContext: { ...fixture.options.verificationContext, expectedPackage: content.data.package } } }, content: content.data };
}

describe('inline opening preset publication', () => {
  it('preserves new content through draft storage and old scoped basic edits', () => {
    const original = draft();
    const encoded = encodeAuthoringDraftForStorage(original);
    expect(encoded.envelope.schemaVersion).toBe(2);
    const read = decodeAuthoringDraftFromStorage(encoded.envelope, encoded);
    const updated = updateDraftBasic(read.data, { version: '1.0.0', displayName: '改名', summary: original.summary, tags: [] });
    expect(updated.openingPresets).toEqual(original.openingPresets);
    expect(updated.ordering.openingPresetOrder).toEqual([entryId]);
  });

  it('checks historical draft hashes before normalizing to empty presets', () => {
    const current = createBlankAuthoringDraft('旧草稿');
    const { openingPresets: ignored, ordering, ...data } = current;
    const { openingPresetOrder: ignoredOrder, ...oldOrdering } = ordering;
    void ignored; void ignoredOrder;
    const old = authoringDraftEnvelopeSchemaV1.parse({ schemaVersion: 1, data: { ...data, ordering: oldOrdering } });
    const bytes = Buffer.from(requireCanonicalJson(old));
    const identity = { contentHash: createHash('sha256').update(bytes).digest('hex'), payloadBytes: bytes.byteLength };
    expect(decodeAuthoringDraftFromStorage(old, identity).data.openingPresets).toEqual({});
    expect(() => decodeAuthoringDraftFromStorage({ ...old, data: { ...old.data, displayName: '篡改' } }, identity)).toThrow();
  });

  it('builds and hostile-reader verifies a manifest-only preset archive without runtime dependencies', async () => {
    const { fixture, content } = projected();
    const submission = submissionContentCodec.encode(content);
    expect(submission.schemaVersion).toBe(2);
    const compiled = compileDymodContent({ submissionContent: submission.data, verifiedPublicBlobs: [] });
    expect(compiled.files).toEqual([]);
    expect(compiled.entries).toEqual({});
    const result = await buildDymodArchive(compiled, fixture.options);
    expect(result.manifest.schemaVersion).toBe(2);
    expect(workshopDymodManifestSchemaV2.parse(result.manifest).payload.openingPresets).toEqual(content.openingPresets);
    expect(workshopDymodManifestSchemaV1.safeParse(result.manifest).success).toBe(false);
    const verified = await readDymodArchive(result.artifactBytes, fixture.options);
    expect(verified.manifest).toEqual(result.manifest);
    expect(() => fixture.options.signatureVerifier.verify({ ...result.manifest, payload: { ...result.manifest.payload, openingPresets: { [entryId]: { ...preset, displayName: '篡改' } } } })).toThrow();
    const artifact = { sha256: result.artifactSha256, byteLength: result.artifactBytes.byteLength, mediaType: 'application/vnd.daoyuan.dymod+zip' };
    expect(workshopReleaseDocumentSchemaV2.safeParse({ schemaVersion: 2, package: content.package, summary: content.summary, tags: [], artifact, dependencies: {}, conflicts: {}, entries: {}, openingPresets: content.openingPresets, ordering: content.ordering, readme: null, styles: {}, assets: {} }).success).toBe(true);
    expect(() => requireSignedCompiledDymodContent({ submissionContent: { ...content, openingPresets: { [entryId]: { ...preset, displayName: '未签内容' } } }, verifiedPublicBlobs: [] }, DYMOD_CONTENT_COMPILER_PROFILE_V1, result.manifest)).toThrow();
  });

  it('refuses to discard current presets when a historical v1 projection is requested', () => {
    const { content } = projected();
    expect(() => compileDymodContent({ submissionContent: content, verifiedPublicBlobs: [] }, {
      profile: DYMOD_CONTENT_COMPILER_PROFILE_V1, manifestVersion: 1,
    })).toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    expect(() => compileDymodContent({ submissionContent: content, verifiedPublicBlobs: [] }, {
      profile: DYMOD_CONTENT_COMPILER_PROFILE_V2, manifestVersion: 1,
    })).toThrow(expect.objectContaining({ code: 'CONTENT_COMPILER_PROFILE_UNSUPPORTED' }));
  });

  it('does not reinterpret malformed current preset input as a historical source', () => {
    const { content } = projected();
    const { openingPresetOrder, ...oldOrdering } = content.ordering;
    void openingPresetOrder;
    expect(() => compileDymodContent({
      submissionContent: { ...content, ordering: oldOrdering }, verifiedPublicBlobs: [],
    } as unknown as CompileDymodContentInput)).toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
  });

  it('keeps mixed-package runtime entries and archive files unchanged', async () => {
    const fixture = createDymodTestBuild();
    const payload = fixture.input.manifestPayloadSource;
    const result = await buildDymodArchive({ ...fixture.input, manifestPayloadSource: { ...payload, openingPresets: { [entryId]: preset }, ordering: { ...payload.ordering, openingPresetOrder: [entryId] } } }, fixture.options);
    expect(result.manifest.payload.entries).toEqual(payload.entries);
    expect(result.files.map((file) => file.path)).toEqual(fixture.input.files.map((file) => file.path));
    const verified = await readDymodArchive(result.artifactBytes, fixture.options);
    expect(verified.manifest.payload.entries).toEqual(payload.entries);
  });

  it('verifies V1 protected bytes with their original version and rejects a retagged root', () => {
    const { input } = createDymodTestBuild();
    const { openingPresets: ignored, ordering, ...payload } = input.manifestPayloadSource;
    const { openingPresetOrder: ignoredOrder, ...oldOrdering } = ordering;
    void ignored; void ignoredOrder;
    const signedInput = { schemaVersion: 1 as const, payload: { ...payload, ordering: oldOrdering, files: [] } };
    const pair = generateKeyPairSync('ed25519');
    const protectedBytes = createDymodProtectedSignatureBytesV1(signedInput, 'historical-key');
    const manifest = { ...signedInput, signature: { algorithm: 'Ed25519' as const, keyId: 'historical-key', value: sign(null, protectedBytes, pair.privateKey).toString('base64url') } };
    const verifier = createEd25519DymodManifestVerifier({ trustDomain: 'preview', keyIds: ['historical-key'], getPublicKey: () => pair.publicKey });
    expect(() => verifier.verify(manifest)).not.toThrow();
    expect(() => verifier.verify({ ...manifest, schemaVersion: 2, payload: { ...manifest.payload, openingPresets: {}, ordering: { ...oldOrdering, openingPresetOrder: [] } } })).toThrow();
  });
});
