import { ImageResponse } from 'next/og';
import { createOgHandler, wikiAvatarUrl } from '@/modules/catalog/publishing/server';

export const runtime = 'nodejs';

const handler = createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
});

export function GET(request: Request) {
  return handler.GET(request);
}
