import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock('shiki/core', () => ({ createHighlighterCore: core.create }));

import { highlightJavaScriptTokens } from './code-block-highlighter';

describe('highlightJavaScriptTokens', () => {
  it('loads the highlighter again after a load that failed', async () => {
    const refused = new Error('chunk unavailable');
    core.create.mockRejectedValueOnce(refused).mockResolvedValueOnce({
      codeToTokens: () => ({ tokens: [[{ content: 'a', htmlStyle: { color: 'red' } }]] }),
    });

    await expect(Effect.runPromise(Effect.flip(highlightJavaScriptTokens('a')))).resolves.toBe(refused);
    await expect(Effect.runPromise(highlightJavaScriptTokens('a'))).resolves
      .toEqual([[{ content: 'a', style: { color: 'red' } }]]);
    await Effect.runPromise(highlightJavaScriptTokens('a'));
    expect(core.create).toHaveBeenCalledTimes(2);
  });
});
