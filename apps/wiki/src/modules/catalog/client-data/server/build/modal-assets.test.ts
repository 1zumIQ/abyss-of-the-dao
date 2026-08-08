import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  modalCharacterAssetCodec,
  modalLinksAssetCodec,
} from '@/modules/catalog/client-data/domain';
import {
  createVersionAliases,
  generateModalCatalogAssets,
} from './modal-assets';

beforeEach(() => {
  vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('modal Catalog asset generation', () => {
  it('treats JavaScript prototype names as ordinary aliases', () => {
    const aliases = createVersionAliases([
      { name: '林若悠', aliases: ['toString', 'constructor', '__proto__'] },
    ]);

    expect(Object.keys(aliases)).toEqual(['toString', 'constructor', '__proto__']);
    expect(Object.hasOwn(aliases, 'toString')).toBe(true);
    expect(Object.hasOwn(aliases, 'constructor')).toBe(true);
    expect(Object.hasOwn(aliases, '__proto__')).toBe(true);
    expect(aliases.__proto__).toBe('林若悠');
  });

  it('derives deterministic manifest references from the generated asset set', async () => {
    const first = await generateModalCatalogAssets();
    const second = await generateModalCatalogAssets();
    const assets = new Map(first.assets.map((asset) => [asset.pathname, asset.body]));

    expect(canonicalizeJson(first.manifest)).toBe(canonicalizeJson(second.manifest));
    for (const bucket of Object.values(first.manifest.versions)) {
      expect(assets.has(bucket.linksAsset.pathname)).toBe(true);
      for (const reference of Object.values(bucket.characters)) {
        expect(assets.has(reference.pathname)).toBe(true);
      }
    }

    const characterReference = first.manifest.versions.v53.characters['林若悠'];
    if (!characterReference) throw new Error('Missing generated modal character');
    const characterBody = assets.get(characterReference.pathname);
    const linksReference = first.manifest.versions.v53.linksAsset;
    const linksBody = assets.get(linksReference.pathname);
    if (!characterBody || !linksBody) throw new Error('Missing generated modal assets');
    const character = modalCharacterAssetCodec.decodeJson(characterBody).data;
    const links = modalLinksAssetCodec.decodeJson(linksBody).data;

    expect(character.generatedAt).toBe(characterReference.identity.generatedAt);
    expect(character.sourceVersion).toBe(characterReference.identity.sourceVersion);
    expect(links.generatedAt).toBe(linksReference.identity.generatedAt);
    expect(links.sourceVersion).toBe(linksReference.identity.sourceVersion);
  });

  it('projects portraits through the selected build provider origin', async () => {
    vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    vi.stubEnv('DAOYUAN_ASSET_ORIGIN', 'https://cloudflare-assets.example');
    vi.stubEnv('NEXT_PUBLIC_ASSET_CDN_BASE_URL', 'https://vercel-assets.example');

    const generated = await generateModalCatalogAssets();
    const reference = generated.manifest.versions.v53.characters['林若悠'];
    if (!reference) throw new Error('Missing generated modal character');
    const body = generated.assets.find((asset) => asset.pathname === reference.pathname)?.body;
    if (!body) throw new Error('Missing generated modal character body');
    const character = modalCharacterAssetCodec.decodeJson(body).data.character;
    const portraitUrls = character.portraits.default.flatMap((portrait) => [
      portrait.url,
      portrait.og.url,
    ]);

    expect(portraitUrls.length).toBeGreaterThan(0);
    expect(portraitUrls.every((url) => (
      new URL(url).origin === 'https://cloudflare-assets.example'
    ))).toBe(true);
  });
});
