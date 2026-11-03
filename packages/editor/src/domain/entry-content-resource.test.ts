import { describe, expect, it } from 'vitest';

import { isAuthenticWorkshopImageError } from '@daoyuan/domain/assets';
import { parseEntryContentResource } from '@daoyuan/domain/entry-content/resource';

import { prepareWorkshopEntryContentResource } from './entry-content-resource';

const encoder = new TextEncoder();
const regexId = '123e4567-e89b-42d3-a456-426614174000';

function nativeRegex(overrides: Readonly<Record<string, unknown>> = {}): Uint8Array {
  return encoder.encode(JSON.stringify({
    id: regexId,
    scriptName: 'Trim blank lines',
    findRegex: '/\\n{3,}/g',
    replaceString: '\n\n',
    trimStrings: [],
    placement: [2],
    disabled: true,
    markdownOnly: false,
    promptOnly: false,
    runOnEdit: true,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    ...overrides,
  }));
}

function nativeScript(): Uint8Array {
  return encoder.encode(JSON.stringify({
    type: 'script',
    id: '0b6f1c2e-6b0a-4b8b-9e57-1a2b3c4d5e6f',
    name: 'Round counter',
    enabled: true,
    content: 'export const rounds = 0;',
    info: '',
    button: { enabled: false, buttons: [] },
    data: {},
  }));
}

async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    if (isAuthenticWorkshopImageError(error)) return error.code;
    throw error;
  }
  throw new Error('Expected a rejection');
}

describe('Regex/script resource preparation', () => {
  it('stores the canonical tagged native entry and seeds metadata from the import', async () => {
    const prepared = await prepareWorkshopEntryContentResource({
      resourceKind: 'regex',
      bytes: nativeRegex(),
      scriptAuthoringEnabled: false,
    });
    const text = new TextDecoder().decode(prepared.canonicalBytes);
    const resource = parseEntryContentResource('regex', JSON.parse(text));

    expect(resource).toMatchObject({ type: 'regex', content: { id: regexId, scriptName: 'Trim blank lines' } });
    expect(prepared).toMatchObject({
      contentVersion: resource.contentVersion,
      seed: { name: 'Trim blank lines', enabled: false, localId: regexId },
    });
  });

  it('prepares equal native content to identical bytes', async () => {
    const reordered = encoder.encode(JSON.stringify(Object.fromEntries(
      Object.entries(JSON.parse(new TextDecoder().decode(nativeRegex()))).reverse(),
    )));
    const [first, second] = await Promise.all([nativeRegex(), reordered].map((bytes) => (
      prepareWorkshopEntryContentResource({ resourceKind: 'regex', bytes, scriptAuthoringEnabled: false })
    )));
    expect(second!.canonicalBytes).toEqual(first!.canonicalBytes);
  });

  it('refuses invalid content, another kind and closed script authoring', async () => {
    await expect(rejectionCode(prepareWorkshopEntryContentResource({
      resourceKind: 'regex',
      bytes: encoder.encode('[{"scriptName":"A"},{"scriptName":"B"}]'),
      scriptAuthoringEnabled: true,
    }))).resolves.toBe('ENTRY_CONTENT_INVALID');
    await expect(rejectionCode(prepareWorkshopEntryContentResource({
      resourceKind: 'script',
      bytes: nativeRegex(),
      scriptAuthoringEnabled: true,
    }))).resolves.toBe('ENTRY_CONTENT_KIND_MISMATCH');
    await expect(rejectionCode(prepareWorkshopEntryContentResource({
      resourceKind: 'script',
      bytes: nativeScript(),
      scriptAuthoringEnabled: false,
    }))).resolves.toBe('ENTRY_CONTENT_INVALID');
    await expect(prepareWorkshopEntryContentResource({
      resourceKind: 'script',
      bytes: nativeScript(),
      scriptAuthoringEnabled: true,
    })).resolves.toMatchObject({ seed: { name: 'Round counter', enabled: true, localId: null } });
  });
});
