import { describe, expect, it } from 'vitest';

import { UnmaterializedWorkshopEntryError } from '@daoyuan/domain/entry-content/facts';

import { regexRulesKind } from './regex';
import { scriptRulesKind } from './script';

const source = {
  kind: 'draft_private', privateObjectId: '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f', blobId: `sha256:${'e'.repeat(64)}`, byteLength: 10,
} as const;

describe('Regex and script rules over resource references', () => {
  it('refuses an unmaterialized Regex instead of projecting nothing', () => {
    const reference = { type: 'regex', name: 'Trim', enabled: true, localId: '3fa85f64-5717-4562-b3fc-2c963f66afa6', source };
    expect(() => regexRulesKind.tavernProjections(reference as never)).toThrow(UnmaterializedWorkshopEntryError);
    // An invalid native body still has no projection.
    expect(regexRulesKind.tavernProjections({ type: 'regex', content: {} } as never)).toEqual([]);
  });

  it('refuses an unmaterialized script instead of reading an absent body', () => {
    const reference = { type: 'script', name: 'Round counter', enabled: true, source };
    expect(() => scriptRulesKind.codeFindings!(reference as never)).toThrow(UnmaterializedWorkshopEntryError);
    expect(scriptRulesKind.codeFindings!({ type: 'script', content: { content: 'export {};' } } as never)).toEqual([]);
  });
});
