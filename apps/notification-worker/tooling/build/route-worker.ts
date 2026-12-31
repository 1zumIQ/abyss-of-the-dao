import { resolve } from 'node:path';

import { parseAuthSessionRuntimeConfigSchema } from '@daoyuan/auth/session/config';
import type { RouteWorker } from '@daoyuan/workers-builds/route-worker';
import * as z from 'zod';

export const notificationRouteWorker = {
  projectRoot: resolve(import.meta.dirname, '../..'),
  packageName: '@daoyuan/notification-worker',
  label: 'Notification Worker',
  variables: { DAOYUAN_AUTH_SESSION_SECRET: z.string() },
  invalidVariables: (input) => parseAuthSessionRuntimeConfigSchema(input).invalidVariables,
  // Preview sessions are verified against the origin that Preview serves.
  previewVariables: (origin) => ({ DAOYUAN_AUTH_ORIGIN: origin }),
} satisfies RouteWorker;
