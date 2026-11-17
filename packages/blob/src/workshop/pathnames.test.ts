import { describe, expect, it } from 'vitest';

import {
  SCRIPT_REVIEW_ARTIFACTS_PREFIX,
  SCRIPT_REVIEW_REFERENCES_PREFIX,
  WIKI_SDK_PREFIX,
  buildPackageImageBlobPathname,
  buildPrivateImageBlobPathname,
  buildRegistryCurrentBlobPathname,
  buildRegistryReleaseDocumentBlobPathname,
  buildReleaseArtifactBlobPathname,
  buildReleaseImageBlobPathname,
  buildReleaseImageDerivedBlobPathnames,
  buildReleaseImageOgBlobPathname,
  buildScriptReviewReferencePrefix,
  buildScriptReviewReportBlobPathname,
  buildWikiSdkPrefix,
  isAuthenticPrivateImageBlobPathname,
  parsePrivateImageBlobPathname,
} from './pathnames';

const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac37f01';
const draftId = '019b1022-8a8e-7a86-96e8-3d458ac37f02';
const privateObjectId = '019b1022-8a8e-7a86-96e8-3d458ac37f03';
const sha256 = 'a'.repeat(64);

describe('Workshop Blob pathname policy', () => {
  it('builds the sole stable Registry current-pointer path', () => {
    expect(buildRegistryCurrentBlobPathname()).toBe(
      'workshop-static/registry/v1/current.json',
    );
  });

  it('builds the isolated canonical private object path', () => {
    expect(buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
    })).toBe(
      `packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp`,
    );
  });

  it('builds one private Script Review report path per attempt', () => {
    expect(buildScriptReviewReportBlobPathname({
      packageRecordId,
      submissionId: draftId,
      attemptId: privateObjectId,
    })).toBe(
      `packages/${packageRecordId}/submissions/${draftId}/script-review/${privateObjectId}/report.json`,
    );
    expect(() => buildScriptReviewReportBlobPathname({
      packageRecordId,
      submissionId: '../escape',
      attemptId: privateObjectId,
    })).toThrow();
  });

  it('builds one private prefix per published review SDK commit', () => {
    const revision = 'e71c990607f6c92127151b1f8dad6c79fa03966e';
    expect(buildScriptReviewReferencePrefix(revision)).toBe(`script-review/references/${revision}/`);
    expect(() => buildScriptReviewReferencePrefix('../escape')).toThrow();
  });

  it('builds one private prefix per published Wiki SDK commit, apart from Script Review\'s', () => {
    const revision = 'e71c990607f6c92127151b1f8dad6c79fa03966e';
    expect(buildWikiSdkPrefix(revision)).toBe(`wiki/sdk/${revision}/`);
    expect(() => buildWikiSdkPrefix('main')).toThrow();
    expect(WIKI_SDK_PREFIX.startsWith('script-review/')).toBe(false);
  });

  it('keeps expiring Script Review artifacts apart from reports and review SDK publications', () => {
    const revision = 'e71c990607f6c92127151b1f8dad6c79fa03966e';
    expect(SCRIPT_REVIEW_ARTIFACTS_PREFIX).toBe('script-review/artifacts/');
    expect(SCRIPT_REVIEW_REFERENCES_PREFIX).toBe('script-review/references/');
    for (const durable of [
      buildScriptReviewReportBlobPathname({ packageRecordId, submissionId: draftId, attemptId: privateObjectId }),
      SCRIPT_REVIEW_REFERENCES_PREFIX,
      buildScriptReviewReferencePrefix(revision),
    ]) {
      expect(durable.startsWith(SCRIPT_REVIEW_ARTIFACTS_PREFIX)).toBe(false);
      expect(SCRIPT_REVIEW_ARTIFACTS_PREFIX.startsWith(durable)).toBe(false);
    }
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

  it('builds one package-shared image path for every release of the package', () => {
    expect(buildPackageImageBlobPathname({ packageRecordId, sha256 })).toBe(
      `packages/${packageRecordId}/assets/${sha256}.webp`,
    );
    // Changed bytes get a new object; another package never shares one.
    expect(buildPackageImageBlobPathname({ packageRecordId, sha256: 'b'.repeat(64) }))
      .not.toBe(buildPackageImageBlobPathname({ packageRecordId, sha256 }));
    expect(buildPackageImageBlobPathname({ packageRecordId: draftId, sha256 }))
      .not.toBe(buildPackageImageBlobPathname({ packageRecordId, sha256 }));
  });

  it.each([
    ['a path escape', { packageRecordId: '../production', sha256 }],
    ['an uppercase package ID', { packageRecordId: packageRecordId.toUpperCase(), sha256 }],
    ['a non-v7 package ID', { packageRecordId: '019b1022-8a8e-4a86-96e8-3d458ac37f01', sha256 }],
    ['an uppercase hash', { packageRecordId, sha256: 'A'.repeat(64) }],
    ['a short hash', { packageRecordId, sha256: 'a'.repeat(63) }],
    ['a hash path escape', { packageRecordId, sha256: `${sha256}/escape` }],
    ['a release version', { packageRecordId, sha256, version: '1.0.0' }],
  ])('rejects a package-shared image path with %s', (_label, input) => {
    expect(() => buildPackageImageBlobPathname(input as never)).toThrow();
  });

  it('places the derived OG image beside either published image layout', () => {
    for (const image of [
      buildPackageImageBlobPathname({ packageRecordId, sha256 }),
      buildReleaseImageBlobPathname({ packageRecordId, version: '1.0.0', sha256 }),
    ]) {
      const og = image.replace(/\.webp$/u, '.og-512w-q88.jpg');
      expect(buildReleaseImageOgBlobPathname(image)).toBe(og);
      expect(buildReleaseImageDerivedBlobPathnames(image)).toEqual([og]);
    }
    expect(buildReleaseImageOgBlobPathname(buildPackageImageBlobPathname({ packageRecordId, sha256 })))
      .toBe(`packages/${packageRecordId}/assets/${sha256}.og-512w-q88.jpg`);
    expect(() => buildReleaseImageOgBlobPathname(`packages/${packageRecordId}/${sha256}.webp`)).toThrow();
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
    expect(() => buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
      pathname: 'caller/selected',
    } as never)).toThrow();
  });

  it('parses valid canonical private image pathnames', () => {
    const pathname = buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
    });
    expect(parsePrivateImageBlobPathname(pathname)).toEqual({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
    });
  });

  it('rejects corrupted or malicious private image pathnames on parse', () => {
    expect(parsePrivateImageBlobPathname('packages/not-a-uuid/drafts/...')).toBeNull();
    expect(parsePrivateImageBlobPathname(`packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.png`)).toBeNull();
    expect(parsePrivateImageBlobPathname(`packages/${packageRecordId}/releases/1.0.0/assets/${sha256}.webp`)).toBeNull();
    expect(parsePrivateImageBlobPathname(`packages/${packageRecordId}/drafts/${draftId}/assets/${privateObjectId}/${sha256}.webp/extra`)).toBeNull();
  });

  it('validates private image pathname authenticity against expected entity metadata', () => {
    const validPathname = buildPrivateImageBlobPathname({
      packageRecordId,
      draftId,
      privateObjectId,
      sha256,
    });
    expect(isAuthenticPrivateImageBlobPathname(validPathname, {
      packageRecordId,
      privateObjectId,
      sha256,
    })).toBe(true);

    // Mismatched packageRecordId
    expect(isAuthenticPrivateImageBlobPathname(validPathname, {
      packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37f99',
      privateObjectId,
      sha256,
    })).toBe(false);

    // Mismatched privateObjectId
    expect(isAuthenticPrivateImageBlobPathname(validPathname, {
      packageRecordId,
      privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac37f99',
      sha256,
    })).toBe(false);

    // Mismatched sha256
    expect(isAuthenticPrivateImageBlobPathname(validPathname, {
      packageRecordId,
      privateObjectId,
      sha256: 'b'.repeat(64),
    })).toBe(false);
  });
});
