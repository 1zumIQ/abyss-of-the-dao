import 'server-only';

import { timingSafeEqual, type JsonWebKey } from 'node:crypto';

import { dymodRawPrivateKeySeedSchema } from './signing-config';
import type { DymodSigningKeyring } from '@daoyuan/domain/dymod/signing';

export class DymodSigningKeyIndependenceError extends Error {
  readonly code = 'DYMOD_SIGNING_KEY_INDEPENDENCE_VIOLATION';

  constructor(options?: ErrorOptions) {
    super('.dymod signing keys must be independent from other platform secrets', options);
    this.name = 'DymodSigningKeyIndependenceError';
  }
}

type DymodIndependentPlatformKeyMaterial = Readonly<{
  authSession: Uint8Array;
  discordSubjectLookup: readonly Uint8Array[];
  publisher: Uint8Array;
}>;

/**
 * Composition adapters pass decoded session/HMAC bytes without coupling the
 * .dymod module to Auth or identity configuration ownership.
 */
export function assertDymodSigningKeysAreIndependent(
  signingKeys: DymodSigningKeyring,
  platformKeys: DymodIndependentPlatformKeyMaterial,
): void {
  if (platformKeys.discordSubjectLookup.length === 0) {
    throw new DymodSigningKeyIndependenceError();
  }
  const otherPlatformSecrets = [
    platformKeys.authSession,
    ...platformKeys.discordSubjectLookup,
    platformKeys.publisher,
  ];
  const comparableSecrets = otherPlatformSecrets.map((secret) => {
    if (secret.byteLength !== 32) throw new DymodSigningKeyIndependenceError();
    return Buffer.from(secret);
  });

  for (const keyId of signingKeys.keyIds) {
    const key = signingKeys.requireSigningKey(keyId);
    const jwk: JsonWebKey = key.privateKey.export({ format: 'jwk' });
    const privateSeed = dymodRawPrivateKeySeedSchema.safeParse(jwk.d);
    if (!privateSeed.success) throw new DymodSigningKeyIndependenceError();
    const signingSecret = Buffer.from(privateSeed.data, 'base64url');
    for (const otherSecret of comparableSecrets) {
      if (timingSafeEqual(signingSecret, otherSecret)) {
        throw new DymodSigningKeyIndependenceError();
      }
    }
  }
}
