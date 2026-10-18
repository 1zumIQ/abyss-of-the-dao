import { describe, expect, it } from 'vitest';

import {
  buildPrivateImageBlobPathname,
  buildQuarantineBlobPathname,
  buildRegistryCurrentBlobPathname,
  buildRegistryReleaseDocumentBlobPathname,
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
} from './pathnames';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac37f04';
const sha256 = 'a'.repeat(64);

describe('Workshop Blob pathname policy', () => {
  it('builds the sole stable Registry current-pointer path', () => {
    expect(buildRegistryCurrentBlobPathname()).toBe(
      'workshop-static/registry/v1/current.json',
    );
  });

  it('builds isolated private quarantine and canonical object paths', () => {
    expect(buildQuarantineBlobPathname({ uploadIntentId })).toBe(
      `quarantine/${uploadIntentId}/source`,
    );
    expect(buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
    })).toBe(
      `packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp`,
    );
  });

  it('builds the exact immutable public release paths', () => {
    expect(buildRegistryReleaseDocumentBlobPathname({
      packageRecordId,
      version: '12.34.56',
    })).toBe(`packages/${packageRecordId}/releases/12.34.56/release-document.json`);
    expect(buildReleaseImageBlobPathname({
      packageRecordId,
      version: '12.34.56',
      sha256,
    })).toBe(
      `packages/${packageRecordId}/releases/12.34.56/assets/${sha256}.webp`,
    );
    expect(buildReleaseArtifactBlobPathname({
      packageRecordId,
      version: '12.34.56',
    })).toBe(`packages/${packageRecordId}/releases/12.34.56/artifact.dymod`);
  });

  it.each([
    { packageRecordId: '../production', draftId, privateObjectId, sha256 },
    { packageRecordId, draftId: 'draft/escape', privateObjectId, sha256 },
    { packageRecordId, draftId, privateObjectId, sha256: `${sha256}/escape` },
  ])('rejects client-controlled private path segments', (input) => {
    expect(() => buildPrivateImageBlobPathname(input)).toThrow();
  });

  it.each([
    '1.0.0-beta.1',
    '01.0.0',
    '../1.0.0',
    'latest',
    '999999999999999999999999.0.0',
  ])(
    'rejects non-release storage version %s',
    (version) => {
      expect(() => buildReleaseArtifactBlobPathname({ packageRecordId, version })).toThrow();
    },
  );

  it('rejects unknown fields instead of silently accepting future pathname inputs', () => {
    expect(() => buildQuarantineBlobPathname({
      uploadIntentId,
      pathname: 'caller/selected',
    } as never)).toThrow();
  });
});
