import 'server-only';

import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';

import {
  assertDymodSigningKeysAreIndependent,
} from '@/modules/dymod/server/key-invariants';
import type {
  DymodSigningKeyring,
} from '@/modules/dymod/server/signing-config';
import {
  readWorkshopIdentityKeyConfig,
} from '@/modules/identity/server/config';

function secretBytes(key: { secretKey: { export(): string | Buffer } }): Uint8Array {
  const exported = key.secretKey.export();
  return typeof exported === 'string'
    ? Buffer.from(exported, 'utf8')
    : new Uint8Array(exported);
}

/** Enforces platform-key separation in every independently composed publisher. */
export function assertWorkshopPublicationSigningKeyIsolation(
  signingKeys: DymodSigningKeyring,
  environment: Readonly<Record<string, string | undefined>>,
): void {
  const auth = readAuthSessionRuntimeConfig(environment);
  const identity = readWorkshopIdentityKeyConfig(environment);
  assertDymodSigningKeysAreIndependent(signingKeys, {
    authSession: auth.sessionSecret,
    discordSubjectLookup: [
      secretBytes(identity.discordSubjectLookup.active),
      ...identity.discordSubjectLookup.retained.map(secretBytes),
    ],
    publisher: secretBytes(identity.publisher),
  });
}
