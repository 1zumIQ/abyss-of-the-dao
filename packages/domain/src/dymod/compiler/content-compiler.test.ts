import { dymodEntryDocumentSchema } from '@daoyuan/domain/dymod/manifest-wire';
import { createDymodTestWorldbook, dymodTestContentVersion } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createHash } from 'node:crypto';

import { describe, expect, it } from 'vitest';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';

import {
  WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
  WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE,
} from '@daoyuan/domain/normalized-image';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES, WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES } from '@daoyuan/domain/assets';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { DYMOD_ARCHIVE_WRITER_PROFILE } from '@daoyuan/domain/dymod/build-profile';
import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import {
  DYMOD_CONTENT_COMPILER_PROFILE_V1,
  DYMOD_CONTENT_COMPILER_PROFILE_V2,
  DYMOD_CONTENT_COMPILER_PROFILE_V3,
  DYMOD_CONTENT_COMPILER_PROFILE_V4,
  type DymodContentCompilerProfileV1,
} from '@daoyuan/domain/dymod/content-compiler-profile';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import {
  submissionContentDataSchemaV1,
  submissionContentDataSchema,
  type SubmissionContentData,
  type SubmissionContentDataV1,
} from '@daoyuan/domain/submission/content';

import {
  compileDymodContent,
  measureDymodContentExcess,
  type CompileDymodContentInput,
} from './content-compiler';
import {
  DymodSignedOutputClosureError,
  compileDymodReplaySource,
} from './signed-output';

const publisherId = `pub_v1_${'a'.repeat(32)}`;
const worldbookEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
const regexEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab2';
const characterEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab3';
const snowAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab1';
const nightAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab2';
const unusedAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ab3';
const snowHash = '1'.repeat(64);
const nightHash = '2'.repeat(64);
const unusedHash = '3'.repeat(64);
const decoder = new TextDecoder();

function worldbook(id: number, enabled: boolean) {
  return {
    ...createDymodTestWorldbook(),
    id,
    keys: ['snow'],
    comment: 'Snow',
    content: 'Snow falls.',
    enabled,
    extensions: {
      ...createDymodTestWorldbook().extensions,
      display_index: id,
    },
  };
}

function frozenSource(hash: string, sequence: number) {
  return {
    kind: 'draft_private' as const,
    environment: 'preview' as const,
    privateObjectId: `01890d57-02d8-7cc1-98a1-${String(sequence).padStart(12, '0')}`,
    normalizerVersion: 'static-lossless-webp-v3' as const,
    blobId: `sha256:${hash}`,
    sha256: hash,
    mimeType: 'image/webp' as const,
    width: 1_024,
    height: 1_536,
    byteLength: 512 + sequence,
    blurDataURL: 'data:image/webp;base64,AAAA',
  };
}

/** Profile v4 publishes package-shared images; shipped profiles published release-keyed ones. */
type ImageLayout = 'package' | 'release';

function publicBlob(hash: string, sequence: number, layout: ImageLayout = 'package') {
  const source = frozenSource(hash, sequence);
  return {
    blobId: source.blobId,
    url: layout === 'package'
      ? `https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/assets/${hash}.webp`
      : `https://workshop-public.example/packages/01890d57-02d8-7cc1-98a1-123456789abc/releases/1.0.0/assets/${hash}.webp`,
    sha256: source.sha256,
    mimeType: source.mimeType,
    width: source.width,
    height: source.height,
    byteLength: source.byteLength,
  };
}

function createContent(): SubmissionContentDataV1 {
  return submissionContentDataSchemaV1.parse({
    package: {
      type: 'mod',
      id: `mod:${publisherId}.snow`,
      name: `${publisherId}.snow`,
      version: '1.0.0',
      displayName: 'Snow Pack',
      publisherId,
    },
    summary: 'A snow package',
    tags: ['story'],
    dependencies: { 'daoyuan.core': '>=5.2.0 <6.0.0' },
    conflicts: {},
    entries: {
      [regexEntryId]: {
        type: 'regex',
        content: {
          id: '123e4567-e89b-42d3-a456-426614174000',
          scriptName: 'Snow Regex',
          disabled: true,
          runOnEdit: false,
          findRegex: 'snow',
          trimStrings: [],
          replaceString: 'snow',
          placement: [1, 2],
          substituteRegex: 0,
          minDepth: null,
          maxDepth: null,
          markdownOnly: false,
          promptOnly: false,
        },
      },
      [characterEntryId]: {
        type: 'character',
        content: {
          displayName: 'Snow Character',
          worldbook: {
            ...worldbook(2, false),
            content: '[Snow asset](./assets/snow.webp)',
          },
          images: [{
            assetId: snowAssetId,
            theme: 'default',
            tags: ['snow', 'character'],
            comment: 'Default portrait',
          }, {
            assetId: nightAssetId,
            theme: 'night',
            tags: ['snow'],
          }],
        },
      },
      [worldbookEntryId]: {
        type: 'worldbook',
        content: {
          displayName: 'Snow Worldbook',
          worldbook: {
            ...worldbook(1, true),
            content: '![Night snow][night]\n\n[night]: assets/night.webp "Night"',
          },
          images: [{
            assetId: nightAssetId,
            theme: 'night',
            tags: ['lore'],
            comment: 'Snowy night lore',
          }],
        },
      },
    },
    ordering: {
      worldbookOrder: [worldbookEntryId, characterEntryId],
      regexOrder: [regexEntryId],
      styleOrder: ['assets/theme.css'],
    },
    readme: [
      '[Documentation](https://example.com/docs?q=snow)',
      '',
      '![Snow][portrait]',
      '',
      '[portrait]: ./assets/snow.webp "Portrait"',
    ].join('\n'),
    styles: {
      'assets/theme.css': '.snow { background: image-set(url("./night.webp") 1x); }',
    },
    assets: {
      [snowAssetId]: {
        label: 'Snow',
        path: 'assets/snow.webp',
        blobId: `sha256:${snowHash}`,
        source: frozenSource(snowHash, 1),
      },
      [nightAssetId]: {
        label: 'Night snow',
        path: 'assets/night.webp',
        blobId: `sha256:${nightHash}`,
        source: frozenSource(nightHash, 2),
      },
    },
  });
}

/** The V1 fixture as current content, whose entries state that they are additions. */
function currentContent(
  content: SubmissionContentDataV1 | SubmissionContentData,
  scripts: Readonly<Record<string, unknown>> = {},
): SubmissionContentData {
  if ('contentVersion' in content) return content;
  return {
    ...content,
    contentVersion: dymodTestContentVersion,
    openingPresets: {},
    entries: {
      ...Object.fromEntries(Object.entries(content.entries).map(([id, entry]) => [id, { ...entry, operation: 'add' }])),
      ...Object.fromEntries(Object.entries(scripts).map(([id, script]) => [id, { type: 'script', operation: 'add', content: script }])),
    } as SubmissionContentData['entries'],
    ordering: { ...content.ordering, openingPresetOrder: [], scriptOrder: Object.keys(scripts) },
  };
}

function createInput(
  content: SubmissionContentDataV1 | SubmissionContentData = createContent(),
  layout: ImageLayout = 'package',
): CompileDymodContentInput {
  return {
    submissionContent: currentContent(content),
    verifiedPublicBlobs: [publicBlob(nightHash, 2, layout), publicBlob(snowHash, 1, layout)],
  };
}

/** The fixture without any published image: no asset, entity image, or resource reference. */
function createImagelessContent(): SubmissionContentDataV1 {
  const content = createContent();
  const character = content.entries[characterEntryId];
  const lore = content.entries[worldbookEntryId];
  if (character?.type !== 'character' || lore?.type !== 'worldbook') throw new Error('Expected entity fixtures');
  return submissionContentDataSchemaV1.parse({
    ...content,
    entries: {
      ...content.entries,
      [characterEntryId]: {
        ...character,
        content: { ...character.content, worldbook: { ...character.content.worldbook, content: 'Snow.' }, images: [] },
      },
      [worldbookEntryId]: {
        ...lore,
        content: { ...lore.content, worldbook: { ...lore.content.worldbook, content: 'Night snow.' }, images: [] },
      },
    },
    readme: '[Documentation](https://example.com/docs?q=snow)',
    styles: { 'assets/theme.css': '.snow { color: white; }' },
    assets: {},
  });
}

function asEntryContentV2(content: SubmissionContentDataV1, scripts: Readonly<Record<string, unknown>> = {}) {
  return submissionContentDataSchema.parse(currentContent(content, scripts));
}

const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab9';
const script = {
  name: 'Round counter',
  enabled: true,
  content: "eventOn('message_received', () => {});",
  info: '',
  button: { enabled: true, buttons: [{ name: 'Reset', visible: true }] },
  data: { rounds: 0, labels: ['a'] },
  export_with: { data: true, button: false },
};

function compiledDigest(compiled: ReturnType<typeof compileDymodContent>): string {
  return createHash('sha256').update(canonicalizeJson({
    manifestVersion: compiled.manifestVersion,
    manifestPayloadSource: compiled.manifestPayloadSource,
    files: compiled.files.map((file) => ({
      path: file.path,
      sha256: createHash('sha256').update(file.bytes).digest('hex'),
    })),
  })).digest('hex');
}

function createImageHeavyInput(
  imageCount: number,
  byteLength: number,
) {
  if (imageCount < 2) throw new Error('Image-heavy fixture requires two entity images');
  const content = createImagelessContent();
  const character = content.entries[characterEntryId];
  if (character?.type !== 'character') throw new Error('Expected Character fixture');
  const assets: SubmissionContentDataV1['assets'] = {};
  const verifiedPublicBlobs: CompileDymodContentInput['verifiedPublicBlobs'] = [];
  const assetIds: string[] = [];

  for (let index = 1; index <= imageCount; index += 1) {
    const suffix = String(index).padStart(12, '0');
    const assetId = `asset_01890d57-02d8-7cc1-98a1-${suffix}`;
    const hash = index.toString(16).padStart(64, '0');
    const source = { ...frozenSource(hash, index), byteLength };
    assetIds.push(assetId);
    assets[assetId] = {
      label: `Image ${index}`,
      path: `assets/image_${index}.webp`,
      blobId: source.blobId,
      source,
    };
    verifiedPublicBlobs.push({
      ...publicBlob(hash, index),
      byteLength,
    });
  }

  return {
    submissionContent: asEntryContentV2({
      ...content,
      entries: {
        ...content.entries,
        [characterEntryId]: {
          ...character,
          content: {
            ...character.content,
            images: assetIds.map((assetId, index) => ({
              assetId,
              theme: `theme-${index + 1}`,
              tags: [`image-${index + 1}`],
            })),
          },
        },
      },
      readme: null,
      assets,
    }),
    verifiedPublicBlobs,
  };
}

function fileSource(
  result: ReturnType<typeof compileDymodContent>,
  path: string,
): string {
  const file = result.files.find((candidate) => candidate.path === path);
  if (!file) throw new Error(`Missing test file ${path}`);
  return decoder.decode(file.bytes);
}

/**
 * Recorded output of the release-keyed fixture under each shipped profile:
 * canonical payload source and file digests. Profile v4 must never move these.
 */
const SHIPPED_PROFILE_DIGESTS = {
  'v1': '89dd050ae39f28ad3b57f01a0c16c4ac22f2e1b6996b778e177e94dce83d8ffa',
  'v1-manifest-v2': '1aac0f6de480b0c58f129d72f3befa2387fc5399fa64e8a91f9b97e0ac6a9ab4',
  'v2': '1aac0f6de480b0c58f129d72f3befa2387fc5399fa64e8a91f9b97e0ac6a9ab4',
  'v3': '1aac0f6de480b0c58f129d72f3befa2387fc5399fa64e8a91f9b97e0ac6a9ab4',
  'v3-manifest-v3': 'e089313645d1cd495dfed616372c79c9bf44d5b6a4ca8435429ec5e74d4e7488',
};

describe('dymod content compiler', () => {
  it.each(['worldbook', 'readme', 'css'] as const)('stops oversized %s expansion before resolving later resources', (kind) => {
    const content = createContent();
    if (kind === 'worldbook') {
      const entry = content.entries[worldbookEntryId];
      if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
      entry.content.worldbook.content = `${'![snow](./assets/snow.webp)\n\n'.repeat(6_000)}![missing](./assets/missing.webp)`;
    } else if (kind === 'readme') {
      content.readme = `${'![snow](./assets/snow.webp)\n\n'.repeat(2_000)}![missing](./assets/missing.webp)`;
    } else {
      content.styles['assets/theme.css'] = `.snow { background: ${'url("./snow.webp"),'.repeat(300)}url("./missing.webp"); }`;
    }
    const input = createInput(content);
    expect(() => compileDymodContent({
      ...input,
      verifiedPublicBlobs: input.verifiedPublicBlobs.map(blob => ({
        ...blob, url: `${blob.url}/`.padEnd(WORKSHOP_PUBLIC_BLOB_URL_MAX_BYTES, 'x'),
      })),
    })).toThrow(expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }));
  });

  it('measures image links at the longest release URL, past the file limit and up to the whole payload', () => {
    const styled = (links: number) => {
      const content = createContent();
      content.styles['assets/theme.css'] = `.snow { background: ${Array.from({ length: links }, () => 'url("./night.webp")').join(',')}; }`;
      return asEntryContentV2(content);
    };
    const longestUrl = WORKSHOP_PUBLIC_BLOB_ORIGIN_MAX_BYTES
      + new URL(publicBlob(nightHash, 2).url).pathname.length;
    const measured = styled(2_000);
    expect(measureDymodContentExcess(measured)).toEqual([{
      budget: 'file',
      path: 'assets/theme.css',
      used: measured.styles['assets/theme.css']!.length + 2_000 * (longestUrl - './night.webp'.length),
      limit: WORKSHOP_DYMOD_LIMITS.cssBytes,
    }]);

    const { payloadBytes } = WORKSHOP_DYMOD_LIMITS;
    expect(measureDymodContentExcess(styled(Math.ceil(payloadBytes / longestUrl) + 1)))
      .toEqual([{ budget: 'payload', used: payloadBytes + 1, limit: payloadBytes }]);
  });

  it('projects immutable submission content into deterministic canonical files and payload data', () => {
    const input = createInput();
    const before = structuredClone(input);

    const first = compileDymodContent(input);
    const second = compileDymodContent(input, {
      profile: DYMOD_CONTENT_COMPILER_PROFILE_V4,
    });

    expect(first).toEqual(second);
    expect(input).toEqual(before);
    expect(first.files.map(({ path }) => path)).toEqual([
      'README.md',
      'assets/theme.css',
      `characters/${characterEntryId}.json`,
      `regex/${regexEntryId}.json`,
      `worldbooks/${worldbookEntryId}.json`,
    ]);
    const publishedWorldbook = JSON.parse(
      fileSource(first, `worldbooks/${worldbookEntryId}.json`),
    );
    expect(publishedWorldbook).toEqual({
        displayName: 'Snow Worldbook',
        worldbook: {
          ...worldbook(1, true),
          content: expect.stringContaining(publicBlob(nightHash, 2).url),
        },
        images: [{
          url: publicBlob(nightHash, 2).url,
          theme: 'night',
          tags: ['lore'],
          comment: 'Snowy night lore',
        }],
      });
    expect(publishedWorldbook.worldbook.content).not.toContain('assets/night.webp');
    const publishedCharacter = JSON.parse(
      fileSource(first, `characters/${characterEntryId}.json`),
    );
    expect(publishedCharacter).toEqual({
        displayName: 'Snow Character',
        worldbook: {
          ...worldbook(2, false),
          content: expect.stringContaining(publicBlob(snowHash, 1).url),
        },
        images: [{
          url: publicBlob(snowHash, 1).url,
          theme: 'default',
          tags: ['snow', 'character'],
          comment: 'Default portrait',
        }, {
          url: publicBlob(nightHash, 2).url,
          theme: 'night',
          tags: ['snow'],
        }],
      });
    expect(publishedCharacter.worldbook.content).not.toContain('./assets/snow.webp');

    const readme = fileSource(first, 'README.md');
    expect(readme).toContain('https://example.com/docs?q=snow');
    expect(readme).toContain(publicBlob(snowHash, 1).url);
    expect(readme).not.toContain('./assets/snow.webp');
    expect(readme).not.toContain('\r');
    const css = fileSource(first, 'assets/theme.css');
    expect(css).toContain(publicBlob(nightHash, 2).url);
    expect(css).not.toContain('./night.webp');
    expect(first.readme).toBe(readme);
    expect(first.styles['assets/theme.css']).toBe(css);
    expect(first.entries[worldbookEntryId]).toEqual({
      type: 'worldbook',
      operation: 'add',
      defaultEnabled: true,
      content: JSON.parse(fileSource(first, `worldbooks/${worldbookEntryId}.json`)),
    });

    expect(first.manifestPayloadSource).toMatchObject({
      package: { id: `mod:${publisherId}.snow`, version: '1.0.0' },
      entries: {
        [worldbookEntryId]: { defaultEnabled: true },
        [characterEntryId]: { defaultEnabled: false },
        [regexEntryId]: { defaultEnabled: false },
      },
      assets: {
        [snowAssetId]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          blobId: `sha256:${snowHash}`,
        },
      },
    });
    expect(first.manifestPayloadSource.blobs.map(({ blobId }) => blobId)).toEqual([
      `sha256:${snowHash}`,
      `sha256:${nightHash}`,
    ]);
    expect(first.manifestPayloadSource).not.toHaveProperty('files');
    expect(first.manifestPayloadSource).not.toHaveProperty('summary');
    expect(first.manifestPayloadSource.assets[snowAssetId]).not.toHaveProperty('source');

    const firstByte = second.files[0]?.bytes[0];
    if (first.files[0]?.bytes[0] !== undefined) first.files[0].bytes[0] ^= 0xff;
    expect(second.files[0]?.bytes[0]).toBe(firstByte);
  });

  it('requires the sealed profile and signed source metadata for replay', () => {
    const input = createInput();
    const compiled = compileDymodContent(input);
    const manifest = {
      schemaVersion: compiled.manifestVersion,
      payload: {
        ...compiled.manifestPayloadSource,
        files: compiled.files.map((file) => ({
          path: file.path,
          sha256: createHash('sha256').update(file.bytes).digest('hex'),
          byteLength: file.bytes.byteLength,
        })),
      },
      signature: {
        algorithm: 'Ed25519' as const,
        keyId: 'workshop-preview-v1',
        value: 'A'.repeat(86),
      },
    } as Parameters<typeof compileDymodReplaySource>[2];

    expect(compiled.manifestVersion).toBe(4);
    expect(compileDymodReplaySource(
      input,
      DYMOD_CONTENT_COMPILER_PROFILE_V4,
      manifest,
    )).toEqual(compiled);
    // A release with images has only its v4 meaning; relabelling it v3 cannot close.
    expect(() => compileDymodReplaySource(
      input,
      DYMOD_CONTENT_COMPILER_PROFILE_V4,
      { ...manifest, schemaVersion: 3 } as Parameters<typeof compileDymodReplaySource>[2],
    )).toThrow(DymodSignedOutputClosureError);
    expect(() => compileDymodReplaySource(
      input,
      DYMOD_CONTENT_COMPILER_PROFILE_V3,
      manifest,
    )).toThrow(DymodSignedOutputClosureError);

    const tampered = structuredClone(manifest);
    tampered.payload.package.displayName = 'Different package';
    expect(() => compileDymodReplaySource(
      input,
      DYMOD_CONTENT_COMPILER_PROFILE_V4,
      tampered,
    )).toThrow(DymodSignedOutputClosureError);
  });

  it('enforces the canonical image entity name before and after compilation', () => {
    const content = createContent();
    const worldbookEntry = content.entries[worldbookEntryId];
    if (worldbookEntry?.type !== 'worldbook') {
      throw new TypeError('Expected a Worldbook entry fixture');
    }
    const inputWithName = (displayName: string) => createInput({
      ...content,
      entries: {
        ...content.entries,
        [worldbookEntryId]: {
          ...worldbookEntry,
          content: { ...worldbookEntry.content, displayName },
        },
      },
    });

    const boundary = compileDymodContent(inputWithName('名'.repeat(IMAGE_NAME_MAX_LENGTH)));
    expect(JSON.parse(fileSource(
      boundary,
      `worldbooks/${worldbookEntryId}.json`,
    ))).toMatchObject({ displayName: '名'.repeat(IMAGE_NAME_MAX_LENGTH) });

    for (const displayName of ['名'.repeat(IMAGE_NAME_MAX_LENGTH + 1), 'e\u0301', '名称\r别名']) {
      expect(() => compileDymodContent(inputWithName(displayName))).toThrow(
        expect.objectContaining({ code: 'INPUT_INVALID' }),
      );
    }
  });

  it('fails closed instead of dispatching an unknown frozen compiler profile', () => {
    for (const unsupportedProfile of [
      { ...DYMOD_CONTENT_COMPILER_PROFILE_V4, schemaVersion: 5 },
      { ...DYMOD_CONTENT_COMPILER_PROFILE_V3, schemaVersion: 4 },
      { ...DYMOD_CONTENT_COMPILER_PROFILE_V4, schemaVersion: 3 },
    ] as unknown as DymodContentCompilerProfileV1[]) {
      expect(() => compileDymodContent(createInput(), {
        profile: unsupportedProfile,
      })).toThrow(expect.objectContaining({
        code: 'CONTENT_COMPILER_PROFILE_UNSUPPORTED',
      }));
    }
  });

  it('preserves entry Markdown raw HTML while rewriting managed image references', () => {
    const content = createContent();
    const entry = content.entries[worldbookEntryId];
    if (entry?.type !== 'worldbook') throw new Error('Expected Worldbook fixture');
    const compiled = compileDymodContent(createInput({
      ...content,
      entries: {
        ...content.entries,
        [worldbookEntryId]: {
          ...entry,
          content: {
            ...entry.content,
            worldbook: {
              ...entry.content.worldbook,
              content: [
                '<context data-origin="author">Snow falls.</context>',
                '',
                '![Night snow](./assets/night.webp)',
              ].join('\n'),
            },
          },
        },
      },
    }));
    const published = JSON.parse(fileSource(
      compiled,
      `worldbooks/${worldbookEntryId}.json`,
    ));

    expect(published.worldbook.content).toContain(
      '<context data-origin="author">Snow falls.</context>',
    );
    expect(published.worldbook.content).toContain(publicBlob(nightHash, 2).url);
    expect(published.worldbook.content).not.toContain('./assets/night.webp');
  });

  it.each([
    {
      name: 'README raw HTML',
      code: 'README_RAW_HTML_FORBIDDEN',
      mutate(content: SubmissionContentDataV1) {
        return { ...content, readme: '<img src="./assets/snow.webp">' };
      },
    },
    {
      name: 'external entry Markdown images',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        const entry = content.entries[characterEntryId];
        if (entry?.type !== 'character') throw new Error('Expected Character fixture');
        return {
          ...content,
          entries: {
            ...content.entries,
            [characterEntryId]: {
              ...entry,
              content: {
                ...entry.content,
                worldbook: {
                  ...entry.content.worldbook,
                  content: '![External](https://evil.example/entry.webp)',
                },
              },
            },
          },
        };
      },
    },
    {
      name: 'external Markdown images',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return { ...content, readme: '![Snow](https://evil.example/snow.webp)' };
      },
    },
    {
      name: 'unsafe Markdown links',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return { ...content, readme: '[Snow](javascript:alert(1))' };
      },
    },
    {
      name: 'malformed CSS source maps during publication',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return {
          ...content,
          styles: {
            'assets/theme.css': '.hero { background: url(./snow.webp); }\n/*# sourceMappingURL=data:application/json;base32,x */',
          },
        };
      },
    },
    {
      name: 'CSS imports',
      code: 'CSS_IMPORT_FORBIDDEN',
      mutate(content: SubmissionContentDataV1) {
        return {
          ...content,
          styles: { 'assets/theme.css': '@import "https://evil.example/theme.css";' },
        };
      },
    },
    {
      name: 'external CSS resources',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return {
          ...content,
          styles: {
            'assets/theme.css': '.snow { background: url(https://evil.example/snow.webp); }',
          },
        };
      },
    },
    {
      name: 'external CSS resources in at-rule parameters',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return {
          ...content,
          styles: {
            'assets/theme.css': [
              '@supports (background: url(https://evil.example/snow.webp)) {',
              '  .snow { color: white; }',
              '}',
            ].join('\n'),
          },
        };
      },
    },
    {
      name: 'dangling relative references',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return { ...content, readme: '![Missing](./assets/missing.webp)' };
      },
    },
    {
      name: 'dynamic CSS destinations',
      code: 'RESOURCE_REFERENCE_INVALID',
      mutate(content: SubmissionContentDataV1) {
        return {
          ...content,
          styles: { 'assets/theme.css': '.snow { background: var(--snow); }' },
        };
      },
    },
  ])('rejects $name without producing partial output', ({ code, mutate }) => {
    expect(() => compileDymodContent(createInput(mutate(createContent())))).toThrow(
      expect.objectContaining({ code }),
    );
  });

  it('rejects a resource reference that leaves the package as an invalid reference', () => {
    const content = createContent();
    expect(() => compileDymodContent(createInput({
      ...content,
      readme: '![Snow](../../outside/snow.webp)',
    }))).toThrow(expect.objectContaining({ code: 'RESOURCE_REFERENCE_INVALID' }));
  });

  it('requires exact entry/style order and exact asset-to-public-Blob metadata closure', () => {
    const content = createContent();
    expect(() => compileDymodContent(createInput({
      ...content,
      ordering: { ...content.ordering, worldbookOrder: [worldbookEntryId] },
    }))).toThrow(expect.objectContaining({ code: 'ORDERING_INVALID' }));

    const duplicatePath = {
      ...content,
      assets: {
        ...content.assets,
        [nightAssetId]: { ...content.assets[nightAssetId]!, path: 'assets/snow.webp' },
      },
    };
    expect(() => compileDymodContent(createInput(duplicatePath))).toThrow(
      expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }),
    );

    const wrongMetadata = createInput();
    wrongMetadata.verifiedPublicBlobs[0] = {
      ...wrongMetadata.verifiedPublicBlobs[0]!,
      width: 2_048,
    };
    expect(() => compileDymodContent(wrongMetadata)).toThrow(
      expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }),
    );

    const extraBlob = createInput();
    extraBlob.verifiedPublicBlobs.push(publicBlob(unusedHash, 3));
    expect(() => compileDymodContent(extraBlob)).toThrow(
      expect.objectContaining({ code: 'PUBLIC_BLOB_CLOSURE_INVALID' }),
    );
  });

  it.each([
    ['Character', characterEntryId],
    ['Worldbook', worldbookEntryId],
  ] as const)(
    'rejects unknown %s image assets even when their identifiers are well-formed',
    (_kind, entryId) => {
    const content = createContent();
    const entry = content.entries[entryId];
    if (entry === undefined || entry.type === 'regex') {
      throw new Error('Expected entity fixture');
    }
    expect(() => compileDymodContent(createInput({
      ...content,
      entries: {
        ...content.entries,
        [entryId]: {
          ...entry,
          content: {
            ...entry.content,
            images: [{
              ...entry.content.images[0]!,
              assetId: unusedAssetId,
            }],
          },
        },
      },
    }))).toThrow(expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }));
  });

  it('rejects assets that no published entity or document resource references', () => {
    const content = createContent();
    const source = frozenSource(unusedHash, 3);
    expect(() => compileDymodContent({
      submissionContent: currentContent({
        ...content,
        assets: {
          ...content.assets,
          [unusedAssetId]: {
            label: 'Unused',
            path: 'assets/unused.webp',
            blobId: source.blobId,
            source,
          },
        },
      }),
      verifiedPublicBlobs: [
        publicBlob(nightHash, 2),
        publicBlob(snowHash, 1),
        publicBlob(unusedHash, 3),
      ],
    })).toThrow(expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }));
  });

  it('treats the canonical package cover as a release resource root', () => {
    const content = createContent();
    const source = frozenSource(unusedHash, 3);
    const result = compileDymodContent({
      submissionContent: currentContent({
        ...content,
        assets: {
          ...content.assets,
          [unusedAssetId]: {
            label: 'Package cover',
            path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
            blobId: source.blobId,
            source,
          },
        },
      }),
      verifiedPublicBlobs: [
        publicBlob(nightHash, 2),
        publicBlob(snowHash, 1),
        publicBlob(unusedHash, 3),
      ],
    });

    expect(result.manifestPayloadSource.assets[unusedAssetId]).toMatchObject({
      path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
      blobId: source.blobId,
    });
  });

  it('enforces the shared deterministic archive build profile before ZIP assembly', () => {
    const content = createContent();
    expect(() => compileDymodContent(createInput({
      ...content,
      styles: { 'assets/theme.css': '.snow{color:white}\n'.repeat(30_000) },
    }))).toThrow(expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }));
  });

  it('fills the payload of the archive writer profile and rejects one byte more', () => {
    const { maxEntryDocumentBytes, maxPayloadFileBytes } = DYMOD_ARCHIVE_WRITER_PROFILE.limits;
    const documentRoom = Math.min(maxEntryDocumentBytes, WORKSHOP_CONTENT_LIMITS.text) - 4_096;
    const ids = Array.from(
      { length: Math.ceil(maxPayloadFileBytes / documentRoom) + 1 },
      (_, index) => `entry_01890d57-02d8-7cc1-98a1-${(0xa000 + index).toString(16).padStart(12, '0')}`,
    );
    const content = createContent();
    const regex = content.entries[regexEntryId];
    if (regex?.type !== 'regex') throw new Error('Expected Regex fixture');
    const padded = (paddings: readonly number[]) => createInput({
      ...content,
      entries: {
        ...content.entries,
        ...Object.fromEntries(ids.map((id, index) => [id, {
          type: 'regex' as const,
          content: {
            ...regex.content,
            id: `123e4567-e89b-42d3-a456-${(0xa000 + index).toString(16).padStart(12, '0')}`,
            replaceString: 'x'.repeat(paddings[index] ?? 0),
          },
        }])),
      },
      ordering: { ...content.ordering, regexOrder: [...content.ordering.regexOrder, ...ids] },
    });
    const payloadBytes = (input: CompileDymodContentInput) => compileDymodContent(input).files
      .reduce((sum, file) => sum + file.bytes.byteLength, 0);

    let remaining = maxPayloadFileBytes - payloadBytes(padded([]));
    const paddings = ids.map(() => {
      const padding = Math.min(remaining, documentRoom);
      remaining -= padding;
      return padding;
    });
    expect(remaining).toBe(0);
    expect(payloadBytes(padded(paddings))).toBe(maxPayloadFileBytes);
    const oneMore = [...paddings.slice(0, -1), paddings.at(-1)! + 1];
    expect(() => compileDymodContent(padded(oneMore)))
      .toThrow(expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }));
  });

  it.each([
    ['width', { width: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }],
    ['height', { height: WORKSHOP_NORMALIZED_IMAGE_MAX_EDGE + 1 }],
    ['byte length', { byteLength: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1 }],
  ])('rejects public image %s above the normalized image policy', (_label, metadata) => {
    const input = createInput();
    input.verifiedPublicBlobs[0] = {
      ...input.verifiedPublicBlobs[0]!,
      ...metadata,
    };

    expect(() => compileDymodContent(input)).toThrow(
      expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }),
    );
  });

  it('compiles 1,024 images totaling 1 GiB using only their metadata', () => {
    const input = createImageHeavyInput(1_024, 1024 * 1024);
    const compiled = compileDymodContent(input);
    expect(compiled.manifestPayloadSource.blobs).toHaveLength(1_024);
    expect(measureDymodContentExcess(input.submissionContent)).toEqual([]);
  });

  it.each([
    ['image count', WORKSHOP_DYMOD_LIMITS.imageCount + 1, 1],
    ['distinct image bytes', 129, WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES],
  ] as const)('rejects excess %s before payload output', (_name, count, byteLength) => {
    expect(() => compileDymodContent(createImageHeavyInput(count, byteLength)))
      .toThrow(expect.objectContaining({ code: 'CONTENT_LIMIT_EXCEEDED' }));
  });

  it('profile v3 emits Manifest v2 for entry-content 1, replays a recorded version exactly, and never emits v4', () => {
    const input = createInput(asEntryContentV2(createContent()), 'release');
    const profile = DYMOD_CONTENT_COMPILER_PROFILE_V3;
    const lowered = compileDymodContent(input, { profile });
    expect(lowered.manifestVersion).toBe(2);
    expect(lowered.manifestPayloadSource).not.toHaveProperty('contentVersion');
    expect(lowered.manifestPayloadSource.ordering).not.toHaveProperty('scriptOrder');

    const current = compileDymodContent(input, { profile, manifestVersion: 3 });
    expect(current.manifestVersion).toBe(3);
    expect(current.manifestPayloadSource).toMatchObject({ contentVersion: 1 });
    expect(current.manifestPayloadSource.ordering).not.toHaveProperty('scriptOrder');
    expect(current.files).toEqual(lowered.files);
    expect(compileDymodContent(input, { profile, manifestVersion: 2 })).toEqual(lowered);

    // Only profile v4 names package-shared images, so no earlier profile emits Manifest v4.
    for (const historical of [DYMOD_CONTENT_COMPILER_PROFILE_V1, DYMOD_CONTENT_COMPILER_PROFILE_V2, DYMOD_CONTENT_COMPILER_PROFILE_V3]) {
      expect(() => compileDymodContent(createInput(createContent(), 'release'), { profile: historical, manifestVersion: 4 }))
        .toThrow(expect.objectContaining({ code: 'CONTENT_COMPILER_PROFILE_UNSUPPORTED' }));
    }
    expect(compileDymodContent(createInput(asEntryContentV2(createContent(), { [scriptEntryId]: script }), 'release'), { profile }).manifestVersion).toBe(3);
  });

  it('profile v4 emits Manifest v4 whenever the release publishes an image and refuses an earlier recorded version', () => {
    for (const content of [createContent(), asEntryContentV2(createContent()), asEntryContentV2(createContent(), { [scriptEntryId]: script })]) {
      const input = createInput(content);
      const compiled = compileDymodContent(input);
      expect(compiled.manifestVersion).toBe(4);
      expect(compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 4 })).toEqual(compiled);
      for (const manifestVersion of [2, 3] as const) {
        expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion }))
          .toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
      }
      expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 1 }))
        .toThrow(expect.objectContaining({ code: 'CONTENT_COMPILER_PROFILE_UNSUPPORTED' }));
    }
  });

  it.each([
    ['entry-content 1', () => currentContent(createImagelessContent()), 2],
    ['entry-content 2 with a script entry', () => asEntryContentV2(createImagelessContent(), { [scriptEntryId]: script }), 3],
  ] as const)('profile v4 down-levels an imageless %s release to the Manifest profile v3 emits', (_name, content, expected) => {
    const input: CompileDymodContentInput = { submissionContent: content(), verifiedPublicBlobs: [] };
    const compiled = compileDymodContent(input);
    expect(compiled.manifestVersion).toBe(expected);
    expect(compiled.manifestPayloadSource.blobs).toEqual([]);
    // Without images nothing distinguishes the layouts: the output is profile v3's exactly.
    expect(compiled).toEqual(compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V3 }));

    // Sealed replay reproduces the recorded version exactly; v4 keeps the same files.
    expect(compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: expected })).toEqual(compiled);
    const v4 = compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 4 });
    expect(v4.manifestVersion).toBe(4);
    expect(v4.files).toEqual(compiled.files);
    if (expected === 2) {
      const v3 = compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 3 });
      expect(v3.manifestVersion).toBe(3);
      expect(v3.files).toEqual(compiled.files);
    } else {
      expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 2 }))
        .toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    }
  });

  it.each([
    ['worldbook', worldbookEntryId, 'update'],
    ['character', characterEntryId, 'plot'],
  ] as const)('publishes the %s MVU scope separately from the name and Worldbook body', (kind, id, mvuScope) => {
    const content = asEntryContentV2(createImagelessContent());
    const entry = content.entries[id];
    if (entry?.type !== kind || entry.operation !== 'add') throw new Error('Expected an entity');
    const expected = { ...entry.content, mvuScope };
    entry.content.mvuScope = mvuScope;
    const compiled = compileDymodContent({ submissionContent: content, verifiedPublicBlobs: [] });
    expect(compiled.manifestPayloadSource).toMatchObject({ contentVersion: 5 });
    const body: unknown = JSON.parse(fileSource(compiled, `${kind}s/${id}.json`));
    expect(dymodEntryDocumentSchema(kind, 5).parse(body)).toEqual(expected);
    expect(dymodEntryDocumentSchema(kind, 4).safeParse(body).success).toBe(false);
  });

  it('publishes each character opt-out verbatim and requires a reader of EC 3', () => {
    for (const injection of [{ beautyRankings: false }, { automaticEncounters: false }]) {
      const content = asEntryContentV2(createImagelessContent());
      const entry = content.entries[characterEntryId];
      if (entry?.type !== 'character' || entry.operation !== 'add') throw new Error('Expected a character');
      entry.content.injection = injection;
      const input = { submissionContent: content, verifiedPublicBlobs: [] };
      const compiled = compileDymodContent(input);
      expect(compiled.manifestPayloadSource).toMatchObject({ contentVersion: 3 });
      const body: unknown = JSON.parse(fileSource(compiled, `characters/${characterEntryId}.json`));
      expect(dymodEntryDocumentSchema('character', 3).parse(body)).toMatchObject({ injection });
      expect(dymodEntryDocumentSchema('character', 2).safeParse(body).success).toBe(false);
      expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 2 }))
        .toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    }
  });

  it('compiles a frozen release-keyed fixture under each shipped profile to its recorded output', () => {
    const input = createInput(createContent(), 'release');
    expect(Object.fromEntries([
      ['v1', compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V1 })],
      ['v1-manifest-v2', compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V1, manifestVersion: 2 })],
      ['v2', compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V2 })],
      ['v3', compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V3 })],
      ['v3-manifest-v3', compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V3, manifestVersion: 3 })],
    ].map(([name, compiled]) => [name, compiledDigest(compiled as ReturnType<typeof compileDymodContent>)]))).toEqual(SHIPPED_PROFILE_DIGESTS);
  });

  it('compiles script entries verbatim into the current manifest and never into historical manifests', () => {
    const scripted = asEntryContentV2(createContent(), { [scriptEntryId]: script });

    const compiled = compileDymodContent(createInput(scripted));
    if (compiled.manifestVersion !== 4) throw new Error('Expected the current manifest');
    expect(compiled.manifestPayloadSource.entries[scriptEntryId]).toEqual({
      type: 'script',
      path: `scripts/${scriptEntryId}.json`,
      defaultEnabled: true,
    });
    expect(compiled.manifestPayloadSource.ordering.scriptOrder).toEqual([scriptEntryId]);
    expect(JSON.parse(fileSource(compiled, `scripts/${scriptEntryId}.json`))).toEqual(script);
    expect(compiled.entries[scriptEntryId]).toEqual({ type: 'script', operation: 'add', defaultEnabled: true, content: script });

    expect(compiled.manifestPayloadSource.contentVersion).toBe(2);
    expect(() => compileDymodContent(createInput(scripted), {
      profile: DYMOD_CONTENT_COMPILER_PROFILE_V2,
    })).toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    expect(() => compileDymodContent(createInput(scripted, 'release'), {
      profile: DYMOD_CONTENT_COMPILER_PROFILE_V3,
      manifestVersion: 2,
    })).toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    expect(() => compileDymodContent(createInput({
      ...scripted,
      ordering: { ...scripted.ordering, scriptOrder: [] },
    }))).toThrow(expect.objectContaining({ code: 'ORDERING_INVALID' }));
  });

  it('sorts archive paths by UTF-8 bytes instead of locale collation', () => {
    const content = createContent();
    const result = compileDymodContent(createInput({
      ...content,
      ordering: {
        ...content.ordering,
        styleOrder: ['assets/a_b.css', 'assets/a-b.css'],
      },
      styles: {
        'assets/a_b.css': '.underscore { color: white; }',
        'assets/a-b.css': '.hyphen { color: white; }',
      },
    }));

    expect(result.files
      .map(({ path }) => path)
      .filter((path) => path.endsWith('.css'))).toEqual([
      'assets/a-b.css',
      'assets/a_b.css',
    ]);
  });

  it('rejects additive input fields and non-HTTPS public metadata through Zod', () => {
    const input = createInput() as CompileDymodContentInput & { future?: boolean };
    input.future = true;
    expect(() => compileDymodContent(input)).toThrow(
      expect.objectContaining({ code: 'INPUT_INVALID' }),
    );

    const insecure = createInput();
    insecure.verifiedPublicBlobs[0] = {
      ...insecure.verifiedPublicBlobs[0]!,
      url: 'http://workshop-public.example/image.webp',
    };
    expect(() => compileDymodContent(insecure)).toThrow(
      expect.objectContaining({ code: 'INPUT_INVALID' }),
    );
  });
});

describe('dymod content compiler replacements', () => {
  const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac1';
  const targetOwner = `mod:pub_v1_${'c'.repeat(32)}.characters`;
  const target = { packageId: targetOwner, entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789ac2' };
  const outfitAssetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac3';
  const outfitHash = '4'.repeat(64);
  const outfit = { theme: 'Winter', tags: ['outdoor'] };
  // Patched text is signed as authored: it is no Markdown the package compiles.
  const describeOutfit = { op: 'replace', path: '/worldbook/content', value: '![Outfit](./assets/outfit.webp)' } as const;
  const appendOutfit = { op: 'add', path: '/images/-', value: { assetId: outfitAssetId, ...outfit } } as const;

  function withReplacement(
    patch: readonly object[],
    options: Readonly<{ replacement?: boolean; asset?: boolean }> = {},
  ): CompileDymodContentInput {
    const content = asEntryContentV2(createImagelessContent());
    const asset = options.asset ?? true;
    return {
      submissionContent: submissionContentDataSchema.parse({
        ...content,
        dependencies: { ...content.dependencies, [targetOwner]: '^1.0.0' },
        entries: {
          ...content.entries,
          ...(options.replacement ?? true ? { [replacementId]: { type: 'character', operation: 'replace', target, patch } } : {}),
        },
        assets: asset
          ? { [outfitAssetId]: { label: 'Winter outfit', path: 'assets/outfit.webp', blobId: `sha256:${outfitHash}`, source: frozenSource(outfitHash, 4) } }
          : {},
      }),
      verifiedPublicBlobs: asset ? [publicBlob(outfitHash, 4)] : [],
    };
  }

  it('signs a replacement as its target and ordered patch, with package images at their published URL', () => {
    const compiled = compileDymodContent(withReplacement([appendOutfit, describeOutfit]));
    const published = [{ op: 'add', path: '/images/-', value: { url: publicBlob(outfitHash, 4).url, ...outfit } }, describeOutfit];

    expect(fileSource(compiled, `characters/${replacementId}.json`)).toBe(canonicalizeJson({ target, patch: published }));
    expect(compiled.entries[replacementId]).toEqual({ type: 'character', operation: 'replace', target, patch: published });
  });

  it('publishes field-level asset edits and subsequent copy and move references in document order', () => {
    const compiled = compileDymodContent(withReplacement([
      { op: 'remove', path: '/images/0/url' },
      { op: 'add', path: '/images/0/assetId', value: outfitAssetId },
      { op: 'copy', from: '/images/0', path: '/images/-' },
      { op: 'move', from: '/images/1/assetId', path: '/images/0/assetId' },
      { op: 'remove', path: '/images/1' },
    ]));
    expect(compiled.entries[replacementId]).toMatchObject({ patch: [
      { op: 'remove', path: '/images/0/url' },
      { op: 'add', path: '/images/0/url', value: publicBlob(outfitHash, 4).url },
      { op: 'copy', from: '/images/0', path: '/images/-' },
      { op: 'move', from: '/images/1/url', path: '/images/0/url' },
      { op: 'remove', path: '/images/1' },
    ] });
  });

  it('indexes a replacement at entry-content 4 with no switch and no ordering slot', () => {
    const compiled = compileDymodContent(withReplacement([appendOutfit]));

    expect(compiled.manifestPayloadSource).toMatchObject({
      contentVersion: 4,
      entries: {
        [replacementId]: { type: 'character', operation: 'replace', path: `characters/${replacementId}.json` },
        [worldbookEntryId]: { type: 'worldbook', operation: 'add', defaultEnabled: true },
      },
    });
    expect(compiled.manifestPayloadSource.entries[replacementId]).not.toHaveProperty('defaultEnabled');
    expect(Object.values(compiled.manifestPayloadSource.ordering).flat()).not.toContain(replacementId);
  });

  it('counts the images a patch adds in the release asset closure', () => {
    const compiled = compileDymodContent(withReplacement([appendOutfit]));

    expect(compiled.manifestPayloadSource.assets).toHaveProperty([outfitAssetId]);
    expect(compiled.manifestPayloadSource.blobs.map(({ blobId }) => blobId)).toEqual([`sha256:${outfitHash}`]);
    // The same asset with nothing else naming it leaves the closure open.
    expect(() => compileDymodContent(withReplacement([appendOutfit], { replacement: false })))
      .toThrow(expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }));
  });

  it('rejects a patch image the release does not hold', () => {
    expect(() => compileDymodContent(withReplacement([appendOutfit], { asset: false })))
      .toThrow(expect.objectContaining({ code: 'ASSET_CLOSURE_INVALID' }));
  });

  it('never emits a replacement in a Manifest that predates entry-content 4', () => {
    const input = withReplacement([describeOutfit], { asset: false });
    const compiled = compileDymodContent(input);

    // Imageless, so profile v4 down-levels as far as v3, which tags entry-content 4.
    expect(compiled).toMatchObject({ manifestVersion: 3, manifestPayloadSource: { contentVersion: 4 } });
    expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V4, manifestVersion: 2 }))
      .toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
    expect(() => compileDymodContent(input, { profile: DYMOD_CONTENT_COMPILER_PROFILE_V2 }))
      .toThrow(expect.objectContaining({ code: 'INPUT_INVALID' }));
  });

  it.each([
    ['current', undefined],
    ['v3', DYMOD_CONTENT_COMPILER_PROFILE_V3],
  ] as const)('compiles additions that state their operation to the same %s output as shipped content', (_name, profile) => {
    const compile = (input: CompileDymodContentInput) => (
      profile === undefined ? compileDymodContent(input) : compileDymodContent(input, { profile })
    );
    const shipped = compile(createInput(createContent()));
    const current = compile(createInput(asEntryContentV2(createContent())));

    expect(compiledDigest(current)).toBe(compiledDigest(shipped));
    const index: Readonly<Record<string, object>> = current.manifestPayloadSource.entries;
    expect(Object.values(index).some((entry) => 'operation' in entry)).toBe(false);
  });
});
