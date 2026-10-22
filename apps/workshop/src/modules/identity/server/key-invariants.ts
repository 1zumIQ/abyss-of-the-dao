import 'server-only';

import { timingSafeEqual } from 'node:crypto';

import type { WorkshopIdentityKeyConfig } from './config';

export class WorkshopIdentityKeyIndependenceError extends Error {
  readonly code = 'WORKSHOP_IDENTITY_KEY_INDEPENDENCE_VIOLATION';

  constructor(options?: ErrorOptions) {
    super('Workshop identity keys must be independent from the authentication session key', options);
    this.name = 'WorkshopIdentityKeyIndependenceError';
  }
}

/**
 * Must be called after decoding both auth and Workshop configs at a composition boundary.
 * It intentionally accepts only the auth key bytes so this module never owns auth env loading.
 */
export function assertAuthSessionKeyIsIndependent(
  sessionSecret: Uint8Array,
  workshopConfig: WorkshopIdentityKeyConfig,
): void {
  if (sessionSecret.byteLength !== 32) {
    throw new WorkshopIdentityKeyIndependenceError();
  }

  const sessionKey = Buffer.from(sessionSecret);
  const workshopKeys = [
    workshopConfig.discordSubjectLookup.active,
    ...workshopConfig.discordSubjectLookup.retained,
    workshopConfig.publisher,
  ];

  for (const workshopKey of workshopKeys) {
    const keyMaterial = workshopKey.secretKey.export();
    if (!Buffer.isBuffer(keyMaterial) || keyMaterial.byteLength !== sessionKey.byteLength) {
      throw new WorkshopIdentityKeyIndependenceError();
    }
    if (timingSafeEqual(sessionKey, keyMaterial)) {
      throw new WorkshopIdentityKeyIndependenceError();
    }
  }
}
