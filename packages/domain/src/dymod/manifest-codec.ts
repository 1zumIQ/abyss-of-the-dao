import { matchesCanonicalJsonText, requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import {
  dymodManifestSchemaV4,
  dymodManifestWireSchema,
  type DymodManifestWire,
} from './manifest-wire';
import { DymodManifestSchemaVersion, type DymodManifestV4 } from '@daoyuan/domain/mod-content/manifest';

function invalidJsonError(error: unknown): z.ZodError {
  return new z.ZodError([{
    code: 'custom',
    path: [],
    message: error instanceof Error ? error.message : 'Invalid JSON',
  }]);
}

function decodeJson(raw: string): DymodManifestWire {
  try {
    return dymodManifestWireSchema.parse(JSON.parse(raw) as unknown);
  } catch (error) {
    if (error instanceof z.ZodError) throw error;
    throw invalidJsonError(error);
  }
}

/**
 * Call only after verification against the original version's protected
 * signature input. Future versions add their pure migration in this switch;
 * the artifact bytes and historical manifest are never rewritten.
 */
export function migrateVerifiedDymodManifest(
  manifest: DymodManifestWire,
): DymodManifestWire {
  switch (manifest.schemaVersion) {
    case 1:
    case 2:
    case 3:
    case 4:
      return manifest;
  }
}

export const dymodManifestCodec = Object.freeze({
  schemaVersion: DymodManifestSchemaVersion,
  currentSchema: dymodManifestSchemaV4,
  persistedSchema: dymodManifestWireSchema,

  decodeWire(value: unknown): DymodManifestWire {
    return dymodManifestWireSchema.parse(value);
  },

  safeDecodeWire(value: unknown) {
    return dymodManifestWireSchema.safeParse(value);
  },

  decodeWireJson(raw: string): DymodManifestWire {
    return decodeJson(raw);
  },

  safeDecodeWireJson(raw: string) {
    try {
      return { success: true as const, data: decodeJson(raw) };
    } catch (error) {
      return {
        success: false as const,
        error: error instanceof z.ZodError ? error : invalidJsonError(error),
      };
    }
  },

  decodeCanonicalWireJson(raw: string): DymodManifestWire {
    const manifest = decodeJson(raw);
    if (!matchesCanonicalJsonText(manifest, raw)) {
      throw invalidJsonError(new TypeError('Manifest JSON must use RFC 8785 canonical encoding'));
    }
    return manifest;
  },

  encode(manifest: DymodManifestV4): DymodManifestV4 {
    return dymodManifestSchemaV4.parse(manifest);
  },

  encodeCanonicalJson(manifest: DymodManifestV4): string {
    return requireCanonicalJson(dymodManifestSchemaV4.parse(manifest));
  },
});
