import 'server-only';

import { env } from 'cloudflare:workers';

import {
  workshopProductionAccessRecordSchemaV1,
  type WorkshopProductionAccessProvider,
} from '@/modules/access/server/provider';

export const WORKSHOP_ACCESS_KV_KEY_PREFIX =
  'workshop-access:v1:' as const;

async function accessKey(verifiedDiscordSubject: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifiedDiscordSubject),
  );
  const hex = Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
  return `${WORKSHOP_ACCESS_KV_KEY_PREFIX}${hex}`;
}

export const workshopProductionAccessProvider:
WorkshopProductionAccessProvider = Object.freeze({
  isConfigured() {
    return true;
  },

  async evaluate(verifiedDiscordSubject) {
    const persisted = await env.WORKSHOP_ACCESS.get(
      await accessKey(verifiedDiscordSubject),
      'json',
    );
    if (persisted === null) return false;
    return workshopProductionAccessRecordSchemaV1.parse(persisted).data.allowed;
  },
});
