import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  dymodTrustDomainSchema,
  dymodTrustedPublicKeysSchema,
  WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION,
} from './contracts';
import { withDymodCryptographicJsonPrecondition } from './manifest-wire';

/** Unlike the strict envelope in `./contracts`, this reader strips members a later writer adds. */
export const dymodPublicKeyRegistryDataSchemaV1 = withDymodCryptographicJsonPrecondition(
  z.object({
    trustDomain: dymodTrustDomainSchema,
    keys: dymodTrustedPublicKeysSchema,
  }),
);

const dymodPublicKeyRegistrySchemaV1 = withDymodCryptographicJsonPrecondition(
  createEnvelopeSchema(
    WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION,
    dymodPublicKeyRegistryDataSchemaV1,
  ),
);

export const dymodPublicKeyRegistryCodec = createVersionedEnvelopeCodec({
  schemaVersion: WORKSHOP_DYMOD_PUBLIC_KEY_REGISTRY_SCHEMA_VERSION,
  dataSchema: dymodPublicKeyRegistryDataSchemaV1,
  persistedSchema: dymodPublicKeyRegistrySchemaV1,
});

export type DymodTrustDomain = z.infer<typeof dymodTrustDomainSchema>;
export type DymodPublicKeyRegistryEnvelope = ReturnType<
  typeof dymodPublicKeyRegistryCodec.encode
>;
export type DymodPublicKeyRegistryDataV1 = z.infer<
  typeof dymodPublicKeyRegistryDataSchemaV1
>;
