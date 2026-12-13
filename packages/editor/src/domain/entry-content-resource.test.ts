import { describe, expect, it } from 'vitest';

import { isAuthenticWorkshopImageError } from '@daoyuan/domain/assets';
import {
  parseEntryContentResource,
  WORKSHOP_ENTRY_CONTENT_MAX_BYTES,
  WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES,
} from '@daoyuan/domain/entry-content/resource';

import { prepareWorkshopEntryContentResource } from './entry-content-resource';
import {
  requireWorkshopAuthoringEntrySize,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
} from './section-size';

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

function nativeScript(code = 'export const rounds = 0;'): Uint8Array {
  return encoder.encode(JSON.stringify({
    type: 'script',
    id: '0b6f1c2e-6b0a-4b8b-9e57-1a2b3c4d5e6f',
    name: 'Round counter',
    enabled: true,
    content: code,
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

describe('Regex/script resource bound', () => {
  const prepare = (resourceKind: 'regex' | 'script', text: string) => prepareWorkshopEntryContentResource({
    resourceKind,
    bytes: resourceKind === 'script' ? nativeScript(text) : nativeRegex({ replaceString: text }),
    scriptAuthoringEnabled: true,
  });

  it.each(['script', 'regex'] as const)('admits a %s resource exactly up to the authoring budget', async (kind) => {
    const emptyResourceBytes = (await prepare(kind, '')).canonicalBytes.byteLength;
    const emptyEntryBytes = emptyResourceBytes - WORKSHOP_ENTRY_CONTENT_TAG_MAX_BYTES;
    const exact = await prepare(kind, 'x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyEntryBytes));

    expect(exact.canonicalBytes.byteLength).toBe(WORKSHOP_ENTRY_CONTENT_MAX_BYTES);
    const { type, content } = parseEntryContentResource(kind, JSON.parse(new TextDecoder().decode(exact.canonicalBytes)));
    // The same entry inline, as authoring measured it before it moved to a resource.
    expect(requireWorkshopAuthoringEntrySize({ type, content } as never)).toBe(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES);
    // One byte more: the importer's authoring entry budget refuses it before the resource bound.
    await expect(rejectionCode(prepare(kind, 'x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyEntryBytes + 1))))
      .resolves.toBe('ENTRY_CONTENT_SIZE_EXCEEDED');
  });
});
