import 'server-only';

// Run from apps/workshop with:
// node --conditions=react-server --import tsx src/modules/registry/server/publication/index-composer.bench.ts

import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';

import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  identifyRegistryIndex,
  inspectRegistryIndexBudgetsV1,
  registryIndexWireSchemaV3,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryIndexCanonicalBytes,
  type RegistryIndexWireV3,
} from '@/modules/registry/domain';
import { composeRegistryIndexPublicationV1 } from './index-composer';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const openingDirectory = {
  pathname: 'workshop-static/registry/v1/opening-directories/067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680.json',
  sha256: '067120783ddd58c9c2b137d00ebbdbd42393d00543116b955d77036e44706680',
  byteLength: 65,
};

function packageFixture(index: number): RegistryIndexWireV3['packages'][number] {
  const packageRecordId = `018f0000-0000-7000-8000-${index.toString(16).padStart(12, '0')}`;
  return {
    packageId: `mod:${publisherId}.profile_${index.toString().padStart(5, '0')}`,
    type: 'mod',
    availability: 'available',
    publisher: {
      publisherId,
      currentDisplayName: 'Registry profile publisher',
      currentAvatarUrl: null,
    },
    releases: [{
      version: '1.0.0',
      displayName: 'Registry profile release',
      summary: 'A representative published package with one release and one dependency',
      tags: ['story'],
      publishedAt: '2026-07-20T00:00:00.000Z',
      counts: {
        openingPresets: 0,
        dependencies: 1,
        conflicts: 0,
        worldbookEntries: 1,
        characterEntries: 0,
        regexEntries: 0,
        styles: 0,
        assets: 0,
      },
      dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
      conflicts: {},
      thumbnail: null,
      releaseDocument: {
        pathname: `packages/${packageRecordId}/releases/1.0.0/release-document.json`,
        sha256: 'b'.repeat(64),
        byteLength: 1_024,
        mediaType: 'application/json',
      },
      availability: 'available',
      artifact: {
        sha256: 'f'.repeat(64),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
    }],
  };
}

function representativeIndex(): RegistryIndexWireV3 {
  const packages: RegistryIndexWireV3['packages'] = [];
  const index: RegistryIndexWireV3 = {
    schemaVersion: 3,
    openingDirectory,
    cardManifests: [],
    packages,
  };
  const encoder = new TextEncoder();
  const emptyBytes = encoder.encode(requireCanonicalJson(index)).byteLength;
  packages.push(packageFixture(0));
  const onePackageBytes = encoder.encode(requireCanonicalJson(index)).byteLength;
  const packageCount = Math.ceil((1_600_000 - emptyBytes + 1) / (onePackageBytes - emptyBytes + 1));
  for (let packageIndex = 1; packageIndex < packageCount; packageIndex += 1) {
    packages.push(packageFixture(packages.length));
  }
  return index;
}

type Sample = Readonly<{ wallMs: number; cpuMs: number }>;

async function sample(action: () => unknown | Promise<unknown>): Promise<Sample> {
  const beforeCpu = process.cpuUsage();
  const beforeWall = performance.now();
  await action();
  const wallMs = performance.now() - beforeWall;
  const cpu = process.cpuUsage(beforeCpu);
  return { wallMs, cpuMs: (cpu.user + cpu.system) / 1_000 };
}

async function profile(label: string, action: () => unknown | Promise<unknown>): Promise<void> {
  await action();
  const samples: Sample[] = [];
  for (let index = 0; index < 3; index += 1) samples.push(await sample(action));
  const sort = (key: keyof Sample) => samples.map((value) => value[key]).sort((a, b) => a - b)[1];
  process.stdout.write(`${label}: wall=${sort('wallMs')?.toFixed(1)}ms cpu=${sort('cpuMs')?.toFixed(1)}ms\n`);
}

async function main(): Promise<void> {
  const index = representativeIndex();
  const canonical = new TextEncoder().encode(requireCanonicalJson(index));
  const base = { kind: 'previous' as const, verifiedIndex: await verifyRegistryIndexCanonicalBytes(canonical) };
  const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode({
    kind: 'card_manifests_changed', cardManifests: [],
  });
  process.stdout.write(`index: ${index.packages.length} packages, ${canonical.byteLength} canonical bytes\n`);

  await profile('canonical encode', () => new TextEncoder().encode(requireCanonicalJson(index)));
  await profile('wire schema parse', () => registryIndexWireSchemaV3.parse(index));
  await profile('budget inspect', () => inspectRegistryIndexBudgetsV1(index, 0));
  await profile('canonical byte verify', () => verifyRegistryIndexCanonicalBytes(canonical));
  await profile('brotli quality 11', () => brotliCompressSync(canonical, {
    params: {
      [zlibConstants.BROTLI_PARAM_MODE]: zlibConstants.BROTLI_MODE_TEXT,
      [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
      [zlibConstants.BROTLI_PARAM_SIZE_HINT]: canonical.byteLength,
    },
  }));
  await profile('full composition', () => composeRegistryIndexPublicationV1({
    base,
    sourceEnvelope,
    expectedReleaseExecutionIdentity: null,
  }));
  const identity = await identifyRegistryIndex(index);
  process.stdout.write(`identity: ${identity.sha256}\n`);
}

await main();
