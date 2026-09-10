import 'server-only';

import {
  createHash,
  createPrivateKey,
  createPublicKey,
  type JsonWebKey,
} from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type {
  ManifestPayloadV2,
  PackageIdentityV1,
  WorldbookEntryV1,
} from '@/modules/content/domain';
import {
  createEd25519DymodManifestSigner,
  createEd25519DymodManifestVerifier,
  type BuildDymodArchiveInput,
  type BuildDymodArchiveOptions,
  type DymodArchiveVerificationContextV1,
} from '@/modules/dymod/server';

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

export function createDymodTestPackage(): PackageIdentityV1 {
  const publisherId = `pub_v1_${'a'.repeat(32)}`;
  const name = `${publisherId}.snow`;
  return {
    type: 'mod',
    id: `mod:${name}`,
    name,
    version: '1.0.0',
    displayName: 'Snow',
    publisherId,
  };
}

export function createDymodTestWorldbook(): WorldbookEntryV1 {
  return {
    id: 7,
    keys: [],
    secondary_keys: [],
    comment: '',
    content: 'Snow falls over DaoYuan.',
    constant: false,
    selective: false,
    insertion_order: 100,
    enabled: true,
    position: 'before_char',
    use_regex: true,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: false,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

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

export function createDymodTestBuild(
  options: Readonly<{ assetCount?: number }> = {},
): Readonly<{
  input: BuildDymodArchiveInput & { manifestVersion?: 2; manifestPayloadSource: Omit<ManifestPayloadV2, 'files'> };
  options: Readonly<
    Omit<BuildDymodArchiveOptions, 'verificationContext'>
    & { verificationContext: DymodArchiveVerificationContextV1 }
  >;
  packageIdentity: PackageIdentityV1;
}> {
  const assetCount = options.assetCount ?? 0;
  const packageIdentity = createDymodTestPackage();
  const assets: ManifestPayloadV2['assets'] = {};
  const blobs: ManifestPayloadV2['blobs'] = [];
  const readmeImages: string[] = [];
  for (let index = 1; index <= assetCount; index += 1) {
    const suffix = index.toString(16).padStart(12, '0');
    const assetId = `asset_01890d57-02d8-7cc1-98a1-${suffix}`;
    const hash = blobHash(index);
    const blobId = `sha256:${hash}`;
    const url = `${dymodTestAssetOrigin}/packages/${dymodTestPackageRecordId}/releases/${packageIdentity.version}/assets/${hash}.webp`;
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
  const manifestPayloadSource: BuildDymodArchiveInput['manifestPayloadSource'] = {
    package: packageIdentity,
    dependencies: { 'daoyuan.core': '^5.2.0' },
    conflicts: {},
    openingPresets: {},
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
    },
    assets,
    blobs,
  };
  const signing = createRfc8032SignerAndVerifier(dymodTestSigningKeyId);
  return {
    input: { manifestPayloadSource, files },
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
