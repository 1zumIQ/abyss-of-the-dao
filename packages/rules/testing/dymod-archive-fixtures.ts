import 'server-only';

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type JsonWebKey,
} from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type { ManifestPayloadV3, PackageIdentityV1 } from '@daoyuan/domain/mod-content/manifest';
import {
  createDymodTestPackage,
  createDymodTestWorldbook,
} from '@daoyuan/domain/mod-content/testing/fixtures';
import {
  createEd25519DymodManifestSigner,
  createEd25519DymodManifestVerifier,
} from '@daoyuan/domain/dymod/signing';

import type {
  BuildDymodArchiveInput,
  BuildDymodArchiveOptions,
  DymodArchiveVerificationContextV1,
} from '@daoyuan/rules/dymod-archive';

export const dymodTestEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
export const dymodTestPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789abc';
export const dymodTestAssetOrigin = 'https://workshop-assets.example';
export const dymodTestSigningKeyId = 'rfc8032-test-v1';

const RFC_8032_SEED_HEX = '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60';
const RFC_8032_PUBLIC_HEX = 'd75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a';

export const dymodTestPublicKeyValue = Buffer.from(
  RFC_8032_PUBLIC_HEX,
  'hex',
).toString('base64url');

const utf8Encoder = new TextEncoder();

function canonicalBytes(value: unknown): Uint8Array {
  return utf8Encoder.encode(requireCanonicalJson(value));
}

function blobHash(index: number): string {
  return index.toString(16).padStart(64, '0');
}

function createRfc8032SignerAndVerifier(keyId: string) {
  const privateJwk: JsonWebKey = {
    kty: 'OKP',
    crv: 'Ed25519',
    d: Buffer.from(RFC_8032_SEED_HEX, 'hex').toString('base64url'),
    x: Buffer.from(RFC_8032_PUBLIC_HEX, 'hex').toString('base64url'),
  };
  const privateKey = createPrivateKey({ key: privateJwk, format: 'jwk' });
  const publicKey = createPublicKey(privateKey);
  return {
    signer: createEd25519DymodManifestSigner({
      trustDomain: 'preview',
      keyId,
      privateKey,
    }),
    verifier: createEd25519DymodManifestVerifier({
      trustDomain: 'preview',
      keyIds: Object.freeze([keyId]),
      getPublicKey(candidateKeyId: string) {
        return candidateKeyId === keyId ? publicKey : undefined;
      },
    }),
  };
}

export function createDymodTestArchiveOptions(input: Readonly<{
  keyId: string;
  verificationContext: DymodArchiveVerificationContextV1;
}>): BuildDymodArchiveOptions {
  const signing = createRfc8032SignerAndVerifier(input.keyId);
  return Object.freeze({
    manifestSigner: signing.signer,
    signatureVerifier: signing.verifier,
    expectedSigningKeyId: input.keyId,
    verificationContext: input.verificationContext,
  });
}

/**
 * The public URL of a test image in the layout its Manifest version names:
 * Manifest v4 names the package-shared V2 pathname, v1–v3 the V1 pathname of
 * their release.
 */
export function dymodTestImageUrl(
  sha256: string,
  manifestVersion: 1 | 2 | 3 | 4 = 4,
  version = createDymodTestPackage().version,
): string {
  return manifestVersion >= 4
    ? `${dymodTestAssetOrigin}/packages/${dymodTestPackageRecordId}/assets/${sha256}.webp`
    : `${dymodTestAssetOrigin}/packages/${dymodTestPackageRecordId}/releases/${version}/assets/${sha256}.webp`;
}

/**
 * A signed build input for the current Manifest (v4, package-shared images) by
 * default; `manifestVersion: 3` builds the shipped release-keyed v3 input.
 */
export function createDymodTestBuild<const Version extends 3 | 4 = 4>(
  options: Readonly<{ assetCount?: number; manifestVersion?: Version }> = {},
): Readonly<{
  input: BuildDymodArchiveInput & { manifestVersion?: Version; manifestPayloadSource: Omit<ManifestPayloadV3, 'files'> };
  options: Readonly<
    Omit<BuildDymodArchiveOptions, 'verificationContext'>
    & { verificationContext: DymodArchiveVerificationContextV1 }
  >;
  packageIdentity: PackageIdentityV1;
}> {
  const assetCount = options.assetCount ?? 0;
  const manifestVersion = options.manifestVersion ?? 4;
  const packageIdentity = createDymodTestPackage();
  const assets: ManifestPayloadV3['assets'] = {};
  const blobs: ManifestPayloadV3['blobs'] = [];
  const readmeImages: string[] = [];
  for (let index = 1; index <= assetCount; index += 1) {
    const suffix = index.toString(16).padStart(12, '0');
    const assetId = `asset_01890d57-02d8-7cc1-98a1-${suffix}`;
    const hash = blobHash(index);
    const blobId = `sha256:${hash}`;
    const url = dymodTestImageUrl(hash, manifestVersion, packageIdentity.version);
    assets[assetId] = { label: `Snow ${index}`, path: `assets/snow_${index}.webp`, blobId };
    blobs.push({
      blobId,
      url,
      sha256: hash,
      mimeType: 'image/webp',
      width: 64,
      height: 64,
      byteLength: 128,
    });
    readmeImages.push(`![Snow ${index}](${url})`);
  }

  const files: BuildDymodArchiveInput['files'][number][] = [{
    path: `worldbooks/${dymodTestEntryId}.json`,
    bytes: canonicalBytes({
      displayName: 'Snow',
      worldbook: createDymodTestWorldbook(),
      images: [],
    }),
  }];
  if (assetCount > 0) {
    files.push({
      path: 'README.md',
      bytes: utf8Encoder.encode(`${readmeImages.join('\n\n')}\n`),
    });
  }
  const manifestPayloadSource: Omit<ManifestPayloadV3, 'files'> = {
    package: packageIdentity,
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    openingPresets: {},
    contentVersion: 2,
    entries: {
      [dymodTestEntryId]: {
        type: 'worldbook',
        path: `worldbooks/${dymodTestEntryId}.json`,
        defaultEnabled: true,
      },
    },
    ordering: {
      worldbookOrder: [dymodTestEntryId],
      regexOrder: [],
      styleOrder: [],
      openingPresetOrder: [],
      scriptOrder: [],
    },
    assets,
    blobs,
  };
  const signing = createRfc8032SignerAndVerifier(dymodTestSigningKeyId);
  return {
    input: {
      ...(options.manifestVersion === undefined ? {} : { manifestVersion: options.manifestVersion }),
      manifestPayloadSource,
      files,
    },
    packageIdentity,
    options: {
      manifestSigner: signing.signer,
      signatureVerifier: signing.verifier,
      expectedSigningKeyId: dymodTestSigningKeyId,
      verificationContext: {
        schemaVersion: 1,
        expectedPackage: packageIdentity,
        packageRecordId: dymodTestPackageRecordId,
        publicBlobOrigin: dymodTestAssetOrigin,
        trustedCatalog: {
          cardManifests: [{
            coreVersion: '5.2.0',
            cardManifestHash: `sha256:${'c'.repeat(64)}`,
            components: [{
              id: 'daoyuan.core',
              required: true,
              dependencies: {},
              conflicts: {},
              entries: [],
            }],
          }],
          packages: [],
        },
      },
    },
  };
}

export function dymodTestSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
