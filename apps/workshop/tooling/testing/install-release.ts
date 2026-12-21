import { generateKeyPairSync } from 'node:crypto';
import { z } from 'zod';
import { identifyRegistryIndex } from '@daoyuan/domain/registry/snapshot';
import { createEd25519RegistrySnapshotDescriptorSignerV1 } from '@daoyuan/registry/server/publication/signer';
import { dymodTestPublicKeyValue, dymodTestSigningKeyId } from '@daoyuan/rules/testing/dymod-archive-fixtures';
import type { CompiledDymodContent } from '@daoyuan/domain/dymod/compiler';
import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';
import {
  decodeReleaseDocumentWire, encodeReleaseDocumentForManifest, identifyReleaseDocument, releaseDocumentCounts, type ReleaseDocument,
} from '@daoyuan/domain/registry/release-document';
import type { SubmissionContentData } from '@daoyuan/domain/submission/content';
import type { BuiltDymodArchive } from '@daoyuan/rules/dymod-archive';

/** Native fixtures publish no assets. Keep the document and Index bound to the signed archive. */
export async function installRelease(content: SubmissionContentData, compiled: CompiledDymodContent, built: BuiltDymodArchive) {
  if (built.manifest.schemaVersion === 1) throw new Error('Native fixtures require a current archive build');
  const artifact = { sha256: built.artifactSha256, byteLength: built.artifactBytes.byteLength, mediaType: DYMOD_ARTIFACT_MEDIA_TYPE };
  const wire = encodeReleaseDocumentForManifest(built.manifest, {
    package: content.package, summary: content.summary, tags: content.tags, artifact,
    dependencies: content.dependencies, conflicts: content.conflicts, entries: compiled.entries as ReleaseDocument['entries'],
    openingPresets: content.openingPresets, ordering: content.ordering, readme: compiled.readme, styles: compiled.styles, assets: {},
  });
  const current = decodeReleaseDocumentWire(wire);
  return { document: await identifyReleaseDocument(wire), contentVersion: current.contentVersion, counts: releaseDocumentCounts(current), artifact };
}

/** All variants in one run use the same disposable Worker build trust root. */
export function createInstallRegistrySigner(name: string) {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const keyId = `${name}-install-fixture-v1`;
  const contentBaseUrl = `https://${name}-install-fixture.invalid/`;
  const signer = createEd25519RegistrySnapshotDescriptorSignerV1({ trustDomain: 'preview', keyId, privateKey });
  const key = (value: string) => ({ algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value } as const);
  const keys = {
    [keyId]: key(z.string().parse(publicKey.export({ format: 'jwk' }).x)),
    [dymodTestSigningKeyId]: key(dymodTestPublicKeyValue),
  };
  return async (index: Parameters<typeof identifyRegistryIndex>[0], now: number) => {
    const { sha256, byteLength, bytes } = await identifyRegistryIndex(index);
    const signed = signer.sign({
      trustDomain: 'preview', generation: '1', createdAtEpochMilliseconds: now - 1000,
      contentBaseUrl, indexIdentity: { sha256, byteLength },
    });
    return {
      contentBaseUrl, publicKeyRegistry: { schemaVersion: 1, data: { trustDomain: 'preview', keys } } as const,
      descriptorBytes: [...signed.identity.bytes], indexBytes: [...bytes],
    };
  };
}
