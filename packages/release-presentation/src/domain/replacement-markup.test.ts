import { runPromise } from '@daoyuan/effect-kit/run';
import { describe, expect, it } from 'vitest';

import { isMarkup, isMinified, tidyMarkup } from './replacement-markup';

const minified = '<div class="card"><style>.card{color:#$1;width:$2px}</style><p>$1<b>$<realm></b></p>'
  + '<script>const all=document.querySelectorAll(".card");for(const card of all){card.title=`{{match}} $2`}</script></div>';

it.each([
  ['<b class="name">$1</b>', true],
  ['<br/>', true],
  ['$1 < $2 and 3 > 2', false],
  ['【$1】', false],
])('tells markup from text: %s', (source, markup) => {
  expect(isMarkup(source)).toBe(markup);
});

describe('isMinified', () => {
  it('holds for a few very long lines, not for short markup or for many lines', () => {
    expect(isMinified(minified)).toBe(true);
    expect(isMinified('<b class="name">$1</b> <span>$2</span>')).toBe(false);
    expect(isMinified(minified.replaceAll('>', '>\n'))).toBe(false);
  });

  it('leaves markup alone that would take the formatter seconds', () => {
    expect(isMinified('.a{color:#fff}'.repeat(8_000))).toBe(false);
  });
});

describe('tidyMarkup', () => {
  it('puts elements, rules and statements on lines of their own', async () => {
    const lines = (await runPromise(tidyMarkup(minified)))!.split('\n').map((line) => line.trim());
    expect(lines).toEqual(expect.arrayContaining(['<div class="card">', 'color: #$1;', 'card.title = `{{match}} $2`', '</div>']));
  });

  it('changes nothing but white space, so every mark survives', async () => {
    const bare = (source: string) => source.replace(/\s+/g, '');
    expect(bare((await runPromise(tidyMarkup(minified)))!)).toBe(bare(minified));
  });

  it('gives up a result that is nearly all indentation', async () => {
    const nested = '<div>'.repeat(3_276);
    expect(isMinified(nested)).toBe(true);
    expect(await runPromise(tidyMarkup(nested))).toBeNull();
  });
});
