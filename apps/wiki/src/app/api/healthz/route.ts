import { createHealthzHandler } from '@daoyuan/monitoring/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = createHealthzHandler({
  cdn: 'cloudflare',
  component: 'wiki-runtime',
  zone: 'wiki',
});
