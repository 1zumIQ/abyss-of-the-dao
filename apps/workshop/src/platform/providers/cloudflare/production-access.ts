import 'server-only';

import { env } from 'cloudflare:workers';

import type { WorkshopAccessFlagProvider } from '@/modules/access/server/provider';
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
