import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { VersionedEnvelopeDecoder } from '@daoyuan/schema/versioned-envelope';

import {
  configurationResolvedClosureCodec,
  configurationRootIntentCodec,
  configurationUpgradePlanCodec,
  MAX_WORKSHOP_CONFIGURATION_BYTES,
  MAX_WORKSHOP_CONFIGURATION_UPGRADE_PLAN_BYTES,
  type ConfigurationResolvedClosureDataV1,
  type ConfigurationRootIntentDataV1,
  type ConfigurationUpgradePlanDataV1,
} from '@/modules/configuration/domain';
import { trustedCatalogSnapshotCodec } from '@/modules/resolution/domain';

import { WorkshopConfigurationError } from '@/modules/configuration/domain';

export type CanonicalConfigurationEnvelope<Envelope> = Readonly<{
  envelope: Envelope;
  canonicalJson: string;
  sha256: string;
  byteLength: number;
}>;

function encodeCanonical<Envelope>(
  envelope: Envelope,
  maxBytes = MAX_WORKSHOP_CONFIGURATION_BYTES,
): CanonicalConfigurationEnvelope<Envelope> {
  const canonicalJson = requireCanonicalJson(envelope);
  const byteLength = Buffer.byteLength(canonicalJson, 'utf8');
  if (byteLength > maxBytes) {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_DATA_INVALID',
      'The canonical Workshop configuration exceeds the storage limit',
    );
  }
  return Object.freeze({
    envelope,
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
    byteLength,
  });
}

function decodeStored<Data>(input: Readonly<{
  envelope: unknown;
  expectedHash: string;
  expectedBytes: number;
  codec: VersionedEnvelopeDecoder<Data>;
}>): Readonly<{
  data: Data;
  envelope: Readonly<{ schemaVersion: number; data: Data }>;
}> {
  try {
    const canonicalJson = requireCanonicalJson(input.envelope);
    const actualHash = createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
    const actualBytes = Buffer.byteLength(canonicalJson, 'utf8');
    if (
      actualBytes > MAX_WORKSHOP_CONFIGURATION_BYTES
      || actualHash !== input.expectedHash
      || actualBytes !== input.expectedBytes
    ) {
      throw new TypeError('Stored Workshop configuration identity does not match its payload');
    }
    const envelope = input.codec.decode(input.envelope);
    return Object.freeze({ data: envelope.data, envelope });
  } catch (error) {
    if (error instanceof WorkshopConfigurationError) throw error;
    throw new WorkshopConfigurationError(
      'CONFIGURATION_DATA_INVALID',
      'The stored Workshop configuration is invalid',
      [],
      { cause: error },
    );
  }
}

export function encodeConfigurationRootIntent(data: ConfigurationRootIntentDataV1) {
  return encodeCanonical(configurationRootIntentCodec.encode(data));
}

export function decodeConfigurationRootIntent(
  envelope: unknown,
  expectedHash: string,
  expectedBytes: number,
) {
  return decodeStored({
    envelope,
    expectedHash,
    expectedBytes,
    codec: configurationRootIntentCodec,
  });
}

export function encodeConfigurationClosure(data: ConfigurationResolvedClosureDataV1) {
  return encodeCanonical(configurationResolvedClosureCodec.encode(data));
}

export function decodeConfigurationClosure(
  envelope: unknown,
  expectedHash: string,
  expectedBytes: number,
) {
  return decodeStored({
    envelope,
    expectedHash,
    expectedBytes,
    codec: configurationResolvedClosureCodec,
  });
}

export function encodeConfigurationUpgradePlan(data: ConfigurationUpgradePlanDataV1) {
  return encodeCanonical(
    configurationUpgradePlanCodec.encode(data),
    MAX_WORKSHOP_CONFIGURATION_UPGRADE_PLAN_BYTES,
  );
}

export function hashWorkshopTrustedCatalog(data: Parameters<
  typeof trustedCatalogSnapshotCodec.encode
>[0]): string {
  return createHash('sha256')
    .update(requireCanonicalJson(trustedCatalogSnapshotCodec.encode(data)), 'utf8')
    .digest('hex');
}
