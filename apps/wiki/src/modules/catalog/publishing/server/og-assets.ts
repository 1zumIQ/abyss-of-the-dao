import 'server-only';

import wikiIconInline from './assets/icon-192.png?inline';

function pngDataUrlFromInlineAsset(asset: string | Uint8Array): string {
  if (typeof asset === 'string') {
    return asset.startsWith('data:') ? asset : `data:image/png;base64,${asset}`;
  }

  const chunkSize = 0x8000;
  let binary = '';
  for (let offset = 0; offset < asset.length; offset += chunkSize) {
    binary += String.fromCharCode(...asset.subarray(offset, offset + chunkSize));
  }

  return `data:image/png;base64,${btoa(binary)}`;
}

export const wikiAvatarUrl = pngDataUrlFromInlineAsset(wikiIconInline);
