import { ImageResponse } from 'next/og';
import { wikiAvatarUrl } from '@/modules/catalog/sharing/server/og-assets';
import { createOgHandler } from '@/modules/catalog/sharing/server/og';

export const runtime = 'nodejs';

const handler = createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
});

export function GET(request: Request) {
  return handler.GET(request);
}
