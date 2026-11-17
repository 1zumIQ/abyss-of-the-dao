import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/domain/dymod/media-types';

import { describe, expect, it } from 'vitest';

import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  artifactDownloadCapabilityResponseCodec,
  artifactDownloadCapabilityResponseDataSchemaV1,
} from './artifact-download-capability';

const packageId = `mod:pub_v1_${'a'.repeat(32)}.capability`;
const data = {
  packageId,
  version: '1.2.3',
  artifact: {
    sha256: 'b'.repeat(64),
    byteLength: 2_048,
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
  },
  signingKeyId: 'preview-key',
  download: {
    url: 'https://private.example/exact/artifact.dymod?token=secret',
    validUntil: '2026-07-24T12:05:00.000Z',
  },
} as const;

/** A thrown ZodError, identified by one issue's path and code (plus any other issue fields given). */
const zodIssue = (path: readonly PropertyKey[], code: string, fields: Record<string, unknown> = {}) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code, ...fields })]) });

describe('artifact download capability codec', () => {
  it('writes and reads only the current strict Envelope', () => {
    const encoded = artifactDownloadCapabilityResponseCodec.encode(data);
    expect(encoded).toEqual({ schemaVersion: 1, data });
    expect(artifactDownloadCapabilityResponseCodec.decode(encoded).data)
      .toEqual(data);
    expect(() => artifactDownloadCapabilityResponseCodec.decode({
      schemaVersion: 2,
      data,
    })).toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    expect(() => artifactDownloadCapabilityResponseCodec.decode({
      schemaVersion: 1,
      data: { ...data, privatePathname: 'secret' },
    })).toThrow(zodIssue(['data'], 'unrecognized_keys', { keys: ['privatePathname'] }));
  });

  it('reads the shipped V1 capability bytes frozen at the release reader', () => {
    // Frozen bytes of the e693288 private artifact capability writer.
    expect(decodeFrozenBytes(
      artifactDownloadCapabilityResponseCodec,
      '{"schemaVersion":1,"data":{"packageId":"dlc:daoyuan.capability","version":"1.2.3","artifact":{"sha256":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","byteLength":2048,"mediaType":"application/vnd.daoyuan.dymod+zip"},"signingKeyId":"preview-key","download":{"url":"https://private.example/exact/artifact.dymod?token=secret","validUntil":"2026-07-24T12:05:00.000Z"}}}',
    ).data).toEqual({
      packageId: 'dlc:daoyuan.capability',
      version: '1.2.3',
      artifact: {
        sha256: 'b'.repeat(64),
        byteLength: 2_048,
        mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
      },
      signingKeyId: 'preview-key',
      download: {
        url: 'https://private.example/exact/artifact.dymod?token=secret',
        validUntil: '2026-07-24T12:05:00.000Z',
      },
    });
  });

  it.each([
    'http://private.example/exact/artifact.dymod?token=secret',
    'https://user@private.example/exact/artifact.dymod?token=secret',
    'https://private.example/exact/artifact.dymod?token=secret#fragment',
    'https://private.example/exact artifact.dymod?token=secret',
  ])('rejects a non-canonical private URL without exposing another locator field', (url) => {
    expect(artifactDownloadCapabilityResponseDataSchemaV1.safeParse({
      ...data,
      download: { ...data.download, url },
    }).success).toBe(false);
  });
});
