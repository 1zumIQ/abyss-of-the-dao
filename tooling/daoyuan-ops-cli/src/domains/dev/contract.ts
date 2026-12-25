import { switchFlag } from '@daoyuan/cli/operation';
import * as z from 'zod';

import { defineOperationContract, inCli } from '../../kernel/operation';

/** Every local zone; `start.test.ts` pins this list to `DevelopmentZone`. */
export const DEVELOPMENT_ZONES = Object.freeze({
  wiki: 'wiki',
  workshop: 'workshop',
  scripts: 'scripts',
  'check-ip': 'check-ip',
  notifications: 'notifications',
  og: 'og',
} as const);

/** Local App servers; contracts only, so `--help` loads no server code. */
export const devStartContract = defineOperationContract({
  id: 'dev.start',
  summary: 'Run the local Cloudflare App servers with composed zone origins (streams their output)',
  input: z.strictObject({
    zone: z.array(z.enum(DEVELOPMENT_ZONES)).optional().describe('Zones to start (repeatable; default: every zone)'),
    clean: switchFlag('Free the zone ports and remove .next/dev caches before starting'),
  }),
  mutating: false,
  runsIn: inCli(),
  execution: 'stream',
});
