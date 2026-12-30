import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

const core = vi.hoisted(() => ({ fail: null as Error | null, loads: 0 }));
vi.mock('shiki/core', async (importOriginal) => {
  const shiki = await importOriginal<typeof import('shiki/core')>();
  return {
    ...shiki,
    createHighlighterCore: (...options: Parameters<typeof shiki.createHighlighterCore>) => {
      core.loads += 1;
      const failure = core.fail;
      core.fail = null;
      return failure ? Promise.reject(failure) : shiki.createHighlighterCore(...options);
    },
  };
});

import { CODE_PAGE_LENGTH } from '@daoyuan/ui/code-pages';

import { highlightCodeTokens, type CodeLanguage } from './code-block-highlighter';

const highlight = (code: string, language: CodeLanguage) => Effect.runPromise(highlightCodeTokens(code, language));
const textOf = (lines: Awaited<ReturnType<typeof highlight>>) => (
  lines?.map((line) => line.map(({ content }) => content).join('')).join('\n')
);

describe('highlightCodeTokens', () => {
  it('loads the highlighter again after a load that failed', async () => {
    const refused = new Error('chunk unavailable');
    core.fail = refused;

    await expect(Effect.runPromise(Effect.flip(highlightCodeTokens('a', 'javascript')))).resolves.toBe(refused);
    await expect(highlight('a', 'javascript')).resolves.not.toBeNull();
    await highlight('b', 'javascript');
    expect(core.loads).toBe(2);
  });

  it.each<[CodeLanguage, string]>([
    ['javascript', 'const a = `x\n${b}`; // end\n\n'],
    ['html', '<b class="n">a</b>\n<style>.a { color: red }</style>'],
    ['css', '.a {\n  color: red;\n}'],
    ['json', '{\n  "a": [1, null]\n}'],
    ['ejs', '@@if x\n\n<%\nconst a = 1;\n%>\nText <%= a %> and <%# note\nmore %>\n<% unclosed'],
  ])('keeps every character and line of %s', async (language, code) => {
    expect(textOf(await highlight(code, language))).toBe(code);
  });

  it('keeps colouring a comment that runs across two batches', async () => {
    const code = `/*\n${'a comment line\n'.repeat(2_000)}*/`;

    const lines = await highlight(code, 'javascript');

    expect(new Set(lines!.flat().map(({ color }) => color))).toEqual(new Set(['var(--code-quiet)']));
  });

  it('leaves the text around template tags plain and colours the tags', async () => {
    const [line] = (await highlight('Hello <%= name %>!', 'ejs'))!;

    expect(line!.filter(({ color }) => color === undefined).map(({ content }) => content).join('')).toContain('Hello ');
    expect(line!.filter(({ color }) => color === 'var(--code-tag)').map(({ content }) => content)).toEqual(['<%=', '%>']);
  });

  it('ends a tag still being typed with its line', async () => {
    const [, prose] = (await highlight('<% const a = 1\nplain words return here', 'ejs'))!;

    expect(prose).toEqual([{ content: 'plain words return here' }]);
  });

  it('leaves text over the limit plain', async () => {
    await expect(highlight('a'.repeat(CODE_PAGE_LENGTH + 1), 'javascript')).resolves.toBeNull();
  });
});
