import { describe, expect, it } from 'vitest';

import {
  decodeAgentKnowledgeSearchCursor,
  encodeAgentKnowledgeSearchCursor,
  matchesAgentKnowledgeSearchCursor,
  type AgentKnowledgeSearchCursor,
} from '@daoyuan/publishing/agent-knowledge/contracts';

const continuation: AgentKnowledgeSearchCursor = {
  query: '青木域', scope: 'all', version: 'v53', limit: 5, offset: 10,
  searchRevision: `sha256:${'1'.repeat(64)}`,
  resources: [
    { scope: 'characters', generatedAt: '2026-09-01T00:00:00Z', provider: 'orama' },
    { scope: 'lore', generatedAt: '2026-09-01T00:00:00Z', provider: 'substring' },
  ],
};

function rawCursor(value: unknown): string {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

describe('Wiki Agent search continuation boundary', () => {
  it('round-trips Unicode query and both resource identities in a bounded opaque token', () => {
    const encoded = encodeAgentKnowledgeSearchCursor(continuation);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(encoded.length).toBeLessThanOrEqual(4096);
    expect(decodeAgentKnowledgeSearchCursor(encoded)).toEqual(continuation);
    expect(matchesAgentKnowledgeSearchCursor(
      decodeAgentKnowledgeSearchCursor(encoded), continuation,
    )).toBe(true);
  });

  it('fails closed for malformed bytes, absent fields, and unknown versions', () => {
    for (const cursor of [
      '', 'a'.repeat(4097), 'not+base64', 'ey', '_w',
      rawCursor('not an envelope'),
      rawCursor({ schemaVersion: 2, data: continuation }),
      rawCursor({ schemaVersion: 1, data: { ...continuation, limit: undefined } }),
      rawCursor({ schemaVersion: 1, data: { ...continuation, resources: [] } }),
      rawCursor({ schemaVersion: 1, data: { ...continuation, offset: 0 } }),
      rawCursor({ schemaVersion: 1, data: { ...continuation, offset: 3 } }),
    ]) {
      expect(() => decodeAgentKnowledgeSearchCursor(cursor)).toThrow();
    }
  });
});
