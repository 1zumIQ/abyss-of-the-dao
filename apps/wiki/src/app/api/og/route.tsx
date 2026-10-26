import { ImageResponse } from 'next/og';
import { wikiAvatarUrl } from '@/platform/sharing/og-assets';
import { createOgHandler } from '@/platform/sharing/og';

export const runtime = 'nodejs';

const handler = createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
});

export function GET(request: Request) {
  return handler.GET(request);
}
