import 'server-only';

import { env } from 'cloudflare:workers';

import type { WorkshopAccessFlagProvider } from '@daoyuan/workshop-governance/access/server';
import { evaluateWorkshopAccessFlag } from '@/platform/providers/cloudflare/access-flag';

export const workshopAccessFlagProvider:
WorkshopAccessFlagProvider = Object.freeze({
  async evaluate(verifiedDiscordId) {
    return evaluateWorkshopAccessFlag(
      env.WORKSHOP_ACCESS_FLAGS,
      verifiedDiscordId,
    );
  },
});
