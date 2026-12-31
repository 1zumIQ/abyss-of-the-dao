import { parseRouteWorkerInput } from '@daoyuan/workers-builds/route-worker';
import { expect, it } from 'vitest';

import { ogRouteWorker } from './route-worker';

const input = {
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  DAOYUAN_ENVIRONMENT: 'preview',
  KV_REST_API_URL: 'https://redis.example.com',
  KV_REST_API_TOKEN: 'token',
};

it('deploys with the Redis credentials the running Worker accepts', () => {
  expect(parseRouteWorkerInput(ogRouteWorker, 'preview', input).variables)
    .toEqual({ KV_REST_API_URL: input.KV_REST_API_URL, KV_REST_API_TOKEN: input.KV_REST_API_TOKEN });
  expect(() => parseRouteWorkerInput(ogRouteWorker, 'preview', { ...input, KV_REST_API_URL: 'not a url' })).toThrow('- KV_REST_API_URL');
});
