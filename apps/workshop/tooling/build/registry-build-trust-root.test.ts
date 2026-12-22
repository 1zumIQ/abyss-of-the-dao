import { workshopDymodPublicKeyRegistryEnvelopeSchemaV1 } from '@daoyuan/domain/dymod/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { readRegistryBuildTrustRoot } from '../../registry-build-trust-root.mjs';

const key = (value: string) => ({ algorithm: 'Ed25519', format: 'raw', encoding: 'base64url', value });
const first = key('A'.repeat(43));
const registry = (keys: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  data: { trustDomain: 'preview', keys, ...extra },
});
const manyKeys = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, index) => [
  `key-${index}`,
  key(Buffer.from([index, ...new Uint8Array(31)]).toString('base64url')),
]));

function buildAccepts(document: unknown): boolean {
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
  vi.stubEnv('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', 'https://objects.example');
  vi.stubEnv('DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY', JSON.stringify(document));
  try {
    readRegistryBuildTrustRoot();
    return true;
  } catch {
    return false;
  }
}

afterEach(() => { vi.unstubAllEnvs(); });

// The build config loads before TypeScript, so it keeps its own copy of the schema.
describe('build trust root key registry', () => {
  it.each([
    ['one key', registry({ 'preview-v1': first }), true],
    ['32 keys', registry(manyKeys(32)), true],
    ['33 keys', registry(manyKeys(33)), false],
    ['no key', registry({}), false],
    ['a second name for one key', registry({ 'preview-v1': first, 'preview-v2': first }), false],
    ['an unknown member', registry({ 'preview-v1': first }, { note: 'x' }), false],
    ['an unknown key member', registry({ 'preview-v1': { ...first, note: 'x' } }), false],
    ['an invalid key ID', registry({ 'Preview V1': first }), false],
    ['a non-canonical key', registry({ 'preview-v1': key(`${'A'.repeat(42)}B`) }), false],
    ['another version', { ...registry({ 'preview-v1': first }), schemaVersion: 2 }, false],
  ])('agrees with the domain contract on %s', (_name, document, accepted) => {
    expect(workshopDymodPublicKeyRegistryEnvelopeSchemaV1.safeParse(document).success).toBe(accepted);
    expect(buildAccepts(document)).toBe(accepted);
  });
});
