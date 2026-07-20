import { describe, expect, it } from 'vitest';

import {
  CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION,
  CARD_MANIFEST_SAFE_PREVIEW_LENGTH,
  cardManifestPresentationCodec,
  createSafeEntryPreview,
  deriveBuiltinEntryManagementPath,
} from './presentation';

describe('CardManifest built-in presentation primitives', () => {
  it('strips same-version envelope additions and rejects future versions', () => {
    const current = cardManifestPresentationCodec.encode({
      coreVersion: '5.2.0',
      sourceContentHash: `sha256:${'a'.repeat(64)}`,
      entries: [{
        entryId: 'daoyuan.worldbook.mvu_update',
        sourceBinding: {
          sourceType: 'worldbook',
          sourceId: 227,
          sourceName: '[mvu_update]',
          contentHash: `sha256:${'b'.repeat(64)}`,
        },
        managementPath: 'source.json#data.character_book.entries[id=227]',
        safePreview: null,
      }],
    });

    expect(cardManifestPresentationCodec.decode({
      ...current,
      extension: true,
      data: { ...current.data, extension: true },
    })).toEqual(current);
    expect(cardManifestPresentationCodec.safeDecode({
      ...current,
      schemaVersion: CARD_MANIFEST_PRESENTATION_SCHEMA_VERSION + 1,
    }).success).toBe(false);
    expect(cardManifestPresentationCodec.safeDecode({
      ...current,
      data: {
        ...current.data,
        entries: [{ ...current.data.entries[0]!, extension: true }],
      },
    }).success).toBe(false);
  });

  it('derives canonical management paths from only source type and exact ID', () => {
    expect(deriveBuiltinEntryManagementPath({
      sourceType: 'worldbook',
      sourceId: 227,
      sourceName: 'ignored by path',
      contentHash: `sha256:${'a'.repeat(64)}`,
    })).toBe('source.json#data.character_book.entries[id=227]');
    expect(deriveBuiltinEntryManagementPath({
      sourceType: 'regex',
      sourceId: '42f2dc7e-7433-420e-a2c1-b66c4de0f3bb',
      sourceName: 'also ignored',
      contentHash: `sha256:${'b'.repeat(64)}`,
    })).toBe(
      'source.json#data.extensions.regex_scripts[id=42f2dc7e-7433-420e-a2c1-b66c4de0f3bb]',
    );
  });

  it('normalizes unsafe controls and truncates display text at grapheme boundaries', () => {
    const preview = createSafeEntryPreview(
      `  <script>\u0000  ${'👩‍💻'.repeat(100)}  </script>  `,
    );

    expect(preview).not.toContain('\u0000');
    expect(preview).toMatch(/^<script> /);
    expect(preview?.length).toBeLessThanOrEqual(CARD_MANIFEST_SAFE_PREVIEW_LENGTH);
    expect(createSafeEntryPreview(' \n\t ')).toBeNull();
  });
});
