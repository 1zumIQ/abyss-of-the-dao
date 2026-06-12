import { createShareHandlers } from '../../../server/share-page';

export const runtime = 'edge';

const handlers = createShareHandlers();

export function GET(request: Request) {
  return handlers.GET(request);
}

export function POST(request: Request) {
  return handlers.POST(request);
}
