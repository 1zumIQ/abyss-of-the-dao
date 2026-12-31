import 'server-only';

import { env } from 'cloudflare:workers';
import { WORKSHOP_SHARES_FLAG_KEY } from '@daoyuan/sharing/domain';
import { evaluateWorkshopFeatureFlag } from './access-flag';

export function workshopSharesEnabled(): Promise<boolean> {
  return evaluateWorkshopFeatureFlag(env.WORKSHOP_ACCESS_FLAGS, WORKSHOP_SHARES_FLAG_KEY);
}
