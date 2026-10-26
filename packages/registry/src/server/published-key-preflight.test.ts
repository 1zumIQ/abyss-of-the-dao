import { describe, expect, it } from 'vitest';

import { dymodPublicKeyRegistryCodec } from '@daoyuan/domain/dymod/key-registry';

import {
  assertDymodPublicKeyRegistryCoversPublishedKeys,
  DymodPublicKeyRegistryPreflightError,
} from './published-key-preflight';

function registry(...keyIds: readonly string[]) {
  return dymodPublicKeyRegistryCodec.encode({
    trustDomain: 'preview',
    keys: Object.fromEntries(keyIds.map((keyId, index) => [keyId, {
      algorithm: 'Ed25519' as const,
      format: 'raw' as const,
      encoding: 'base64url' as const,
      value: Buffer.alloc(32, index + 1).toString('base64url'),
    }])),
  });
}

describe('published .dymod signing-key preflight', () => {
  it('accepts an empty or complete published-key subset', () => {
    const configured = registry('preview-current-v1', 'preview-historical-v1');

    expect(() => assertDymodPublicKeyRegistryCoversPublishedKeys(
      configured,
      [],
    )).not.toThrow();
    expect(() => assertDymodPublicKeyRegistryCoversPublishedKeys(
      configured,
      ['preview-historical-v1', 'preview-current-v1'],
    )).not.toThrow();
  });

  it.each([
    ['an omitted published key', ['preview-removed-v1']],
    ['malformed database output', ['not a key id with spaces']],
    ['a non-array database value', { keyId: 'preview-current-v1' }],
  ])('fails generically for %s', (_label, publishedKeyIds) => {
    expect(() => assertDymodPublicKeyRegistryCoversPublishedKeys(
      registry('preview-current-v1'),
      publishedKeyIds,
    )).toThrow(DymodPublicKeyRegistryPreflightError);
  });
});
