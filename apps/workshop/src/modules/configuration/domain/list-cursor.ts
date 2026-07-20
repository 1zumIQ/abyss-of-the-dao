import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

import {
  MAX_WORKSHOP_CONFIGURATION_CURSOR_CHARS,
  opaqueWorkshopConfigurationCursorSchemaV1,
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationIdSchema,
} from './contracts';
import { WorkshopConfigurationError } from './errors';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8', {
  fatal: true,
  ignoreBOM: true,
});
const cursorJsonRootSchema = z.record(z.string(), z.json());

export const workshopConfigurationListCursorPositionSchemaV1 = z.object({
  // PostgreSQL emits the keyset position with to_char(..., 'US"Z"').
  // Accept only that exact UTC microsecond representation so a crafted cursor
  // cannot rely on timestamptz offset conversion or fractional rounding.
  updatedAt: z.iso.datetime({ precision: 6 }),
  configurationId: workshopConfigurationIdSchema,
});

const workshopConfigurationListCursorEnvelopeSchemaV1 = createEnvelopeSchema(
  WorkshopConfigurationProtocolSchemaVersion,
  workshopConfigurationListCursorPositionSchemaV1,
);

const workshopConfigurationListCursorCodec = createVersionedEnvelopeCodec({
  schemaVersion: WorkshopConfigurationProtocolSchemaVersion,
  dataSchema: workshopConfigurationListCursorPositionSchemaV1,
  persistedSchema: workshopConfigurationListCursorEnvelopeSchemaV1,
  migrate: (persisted) => persisted.data,
});

function encodeBase64Url(bytes: Uint8Array): string {
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

function decodeBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/');
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export function encodeWorkshopConfigurationListCursor(
  position: WorkshopConfigurationListCursorPositionV1,
): string {
  try {
    const envelope = workshopConfigurationListCursorCodec.encode(position);
    const encoded = encodeBase64Url(utf8Encoder.encode(requireCanonicalJson(envelope)));
    if (encoded.length > MAX_WORKSHOP_CONFIGURATION_CURSOR_CHARS) {
      throw new TypeError('Workshop configuration cursor exceeds its encoded limit');
    }
    return opaqueWorkshopConfigurationCursorSchemaV1.parse(encoded);
  } catch (error) {
    if (error instanceof WorkshopConfigurationError) throw error;
    throw new WorkshopConfigurationError(
      'CONFIGURATION_LIST_CURSOR_INVALID',
      'The Workshop configuration cursor could not be encoded',
      [],
      { cause: error },
    );
  }
}

export function decodeWorkshopConfigurationListCursor(
  value: string,
): WorkshopConfigurationListCursorPositionV1 {
  try {
    const encoded = opaqueWorkshopConfigurationCursorSchemaV1.parse(value);
    const bytes = decodeBase64Url(encoded);
    if (encodeBase64Url(bytes) !== encoded) {
      throw new TypeError('Workshop configuration cursor Base64URL is not canonical');
    }
    const json = utf8Decoder.decode(bytes);
    const raw = cursorJsonRootSchema.parse(JSON.parse(json));
    if (requireCanonicalJson(raw) !== json) {
      throw new TypeError('Workshop configuration cursor JSON is not canonical');
    }
    return workshopConfigurationListCursorCodec.decode(raw).data;
  } catch (error) {
    if (error instanceof WorkshopConfigurationError) throw error;
    throw new WorkshopConfigurationError(
      'CONFIGURATION_LIST_CURSOR_INVALID',
      'The Workshop configuration cursor is invalid',
      [],
      { cause: error },
    );
  }
}

export type WorkshopConfigurationListCursorPositionV1 = z.infer<
  typeof workshopConfigurationListCursorPositionSchemaV1
>;
