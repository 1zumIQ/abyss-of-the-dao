import { ImageResponse } from 'next/og';
import { wikiAvatarUrl } from '../../../server/og-assets';
import { createOgHandler } from '../../../server/og-render';

export const runtime = 'nodejs';

const handler = createOgHandler({
  ImageResponse,
  wikiAvatarUrl,
});

export function GET(request: Request) {
  return handler.GET(request);
}
