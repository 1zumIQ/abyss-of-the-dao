import { resolve } from 'node:path';

import { parseRedisRestConfigSchema } from '@daoyuan/redis/config';
import type { RouteWorker } from '@daoyuan/workers-builds/route-worker';
import * as z from 'zod';

export const ogRouteWorker = {
  projectRoot: resolve(import.meta.dirname, '../..'),
  packageName: '@daoyuan/og-worker',
  label: 'OG Worker',
  variables: { KV_REST_API_URL: z.string(), KV_REST_API_TOKEN: z.string() },
  invalidVariables: (input) => parseRedisRestConfigSchema(input).invalidVariables,
} satisfies RouteWorker;
