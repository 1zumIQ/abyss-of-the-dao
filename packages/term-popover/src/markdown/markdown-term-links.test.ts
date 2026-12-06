import type { PhrasingContent, Root, RootContent } from 'mdast';
import { unified, type Plugin } from 'unified';
import { describe, expect, it } from 'vitest';
import { createResolvedTermMatcher } from '@daoyuan/content/terms/domain';

import {
  buildMarkdownTermCandidates,
  normalizeSelectedFragment,
  remarkResolvedTermLinks,
  remarkSearchHighlights,
  remarkShareHighlight,
} from './markdown-term-links';

const text = (value: string): PhrasingContent => ({ type: 'text', value });
const image = (alt: string): PhrasingContent => ({ type: 'image', url: `/${alt}.png`, alt });
const strong = (...children: PhrasingContent[]): PhrasingContent => ({ type: 'strong', children });
const emphasis = (...children: PhrasingContent[]): PhrasingContent => ({ type: 'emphasis', children });
const link = (url: string, ...children: PhrasingContent[]): PhrasingContent => ({ type: 'link', url, children });
const paragraph = (...children: PhrasingContent[]): Root => ({
  type: 'root',
  children: [{ type: 'paragraph', children }],
});

/**
 * One line per tree: `{…}` a search or share highlight, `**…**` strong,
 * `_…_` emphasis, `[…](url)` any other link, `<img:alt>` an image and
 * `<html>` raw HTML.
 */
function notation(node: RootContent | Root): string {
  const inner = () => ('children' in node ? (node.children as RootContent[]).map(notation).join('') : '');
  switch (node.type) {
    case 'text':
      return node.value;
    case 'image':
      return `<img:${node.alt}>`;
    case 'html':
      return '<html>';
    case 'strong':
      return `**${inner()}**`;
    case 'emphasis':
      return (node.data as { hName?: string } | undefined)?.hName === 'mark' ? `{${inner()}}` : `_${inner()}_`;
    case 'link':
      return node.url.startsWith('share-highlight://') ? `{${inner()}}` : `[${inner()}](${node.url})`;
    default:
      return inner();
  }
}

function transformed(plugin: Plugin<[], Root, Root>, tree: Root): string {
  return notation(unified().use(plugin).runSync(tree));
}

/** Deterministic PRNG so a failing case reproduces from its seed. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** Characters and images in document order, each with the highlight holding it. */
function leaves(tree: Root): { token: string; highlight: object | undefined }[] {
  const output: { token: string; highlight: object | undefined }[] = [];
  const walk = (node: RootContent | Root, highlight: object | undefined) => {
    const isHighlight = (node.type === 'emphasis' && (node.data as { hName?: string } | undefined)?.hName === 'mark')
      || (node.type === 'link' && node.url.startsWith('share-highlight://'));
    const owner = isHighlight ? node : highlight;
    if (node.type === 'text') {
      for (const character of node.value) output.push({ token: character, highlight: owner });
    } else if (node.type === 'image') {
      output.push({ token: `<img:${node.alt}>`, highlight: owner });
    } else if ('children' in node) {
      for (const child of node.children as RootContent[]) walk(child, owner);
    }
  };
  walk(tree, undefined);
  return output;
}

const highlightPlugins = [
  ['search', remarkSearchHighlights('Snow')],
  ['share', remarkShareHighlight([['Snow']])],
] as const;

describe.each(highlightPlugins)('%s highlights', (_name, plugin) => {
  it.each([
    ['an image right after a highlight', paragraph(text('Snow'), image('a'), text(' falls')), '{Snow}<img:a> falls'],
    ['an image ending the paragraph after a highlight', paragraph(text('Snow'), image('a')), '{Snow}<img:a>'],
    ['an image opening the paragraph before a highlight', paragraph(image('a'), text('Snow')), '<img:a>{Snow}'],
    ['an image in the text before a highlight', paragraph(text('a '), image('a'), text(' Snow')), 'a <img:a> {Snow}'],
    ['an image inside a highlight', paragraph(text('Sn'), image('a'), text('ow')), '{Sn<img:a>ow}'],
    ['an image between adjacent highlights', paragraph(text('Snow'), image('a'), text('Snow')), '{Snow}<img:a>{Snow}'],
    ['raw HTML right after a highlight', paragraph(text('Snow'), { type: 'html', value: '<br>' }), '{Snow}<html>'],
    ['an image in strong text inside a highlight', paragraph(strong(text('Sn'), image('a'), text('ow'))), '{**Sn<img:a>ow**}'],
    ['an image at the end of strong text a highlight ends with', paragraph(strong(text('Snow'), image('a'))), '{**Snow**}**<img:a>**'],
    ['an image at the start of emphasis a highlight starts with', paragraph(emphasis(image('a'), text('Snow'))), '_<img:a>_{_Snow_}'],
    ['images on every side of a highlight', paragraph(image('a'), text('Sn'), image('b'), text('ow'), image('c'), text('!'), image('d')), '<img:a>{Sn<img:b>ow}<img:c>!<img:d>'],
  ])('keeps %s exactly once', (_case, tree, expected) => {
    expect(transformed(plugin, tree)).toBe(expected);
  });

  it('keeps every character and image in order, with images at highlight edges outside', () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const random = mulberry32(seed);
      let images = 0;
      const piece = (depth: number): PhrasingContent => {
        const roll = random();
        if (roll < 0.3) return image(`i${images++}`);
        if (roll < 0.45 && depth < 2) {
          const children = Array.from({ length: Math.floor(random() * 3) }, () => piece(depth + 1));
          return random() < 0.5 ? strong(...children) : emphasis(...children);
        }
        return text(['Snow', 'Sn', 'ow', 'S', 'w', ' '][Math.floor(random() * 6)]!);
      };
      const tree = paragraph(...Array.from({ length: 1 + Math.floor(random() * 6) }, () => piece(0)));
      const before = leaves(structuredClone(tree));
      const after = leaves(unified().use(plugin).runSync(tree));

      expect({ seed, leaves: after.map(({ token }) => token) }).toEqual({ seed, leaves: before.map(({ token }) => token) });
      // A highlight opens and closes on its text, never on an image.
      for (const [index, { highlight }] of after.entries()) {
        if (highlight === undefined || after[index]!.token.length === 1) continue;
        expect({ seed, index, opens: after[index - 1]?.highlight === highlight, closes: after[index + 1]?.highlight === highlight })
          .toEqual({ seed, index, opens: true, closes: true });
      }
    }
  });
});

describe('remarkResolvedTermLinks', () => {
  const matcher = createResolvedTermMatcher(buildMarkdownTermCandidates({
    characterNames: ['Snow'],
    excludeCharacterTerms: new Set(),
    excludeLoreTerms: new Set(),
  }));
  const termLinks = remarkResolvedTermLinks(matcher);

  it.each([
    ['strong text', paragraph(link('/guide', strong(text('Snow')))), '[**Snow**](/guide)'],
    ['emphasized strong text', paragraph(link('/guide', emphasis(strong(text('Snow'))))), '[_**Snow**_](/guide)'],
    ['plain text', paragraph(link('/guide', text('Snow'))), '[Snow](/guide)'],
  ])('leaves a term in an authored link around %s unlinked', (_case, tree, expected) => {
    expect(transformed(termLinks, tree)).toBe(expected);
  });

  it('still links the same term outside the authored link', () => {
    const tree = paragraph(text('Snow and '), link('/guide', strong(text('Snow'))));

    expect(transformed(termLinks, tree)).toMatch(/^\[Snow\]\(term:\/\/[^)]+\) and \[\*\*Snow\*\*\]\(\/guide\)$/);
  });
});

describe('remarkShareHighlight inside authored links', () => {
  it('never inserts a share highlight link inside formatted descendants of an authored link', () => {
    const tree = paragraph(link('/guide', strong(text('Snow'))));

    expect(transformed(remarkShareHighlight([['Snow']]), tree)).toBe('[**Snow**](/guide)');
  });
});

describe('normalizeSelectedFragment', () => {
  // A lone surrogate is the only thing encodeURIComponent rejects.
  const wellFormed = (value: string) => {
    try {
      encodeURIComponent(value);
      return true;
    } catch {
      return false;
    }
  };

  it('drops an emoji the length limit would split', () => {
    const result = normalizeSelectedFragment(`${'a'.repeat(799)}😀`);

    expect(wellFormed(result)).toBe(true);
    expect(result).toBe('a'.repeat(799));
  });

  it('keeps an emoji that ends exactly at the length limit', () => {
    const result = normalizeSelectedFragment(`${'a'.repeat(798)}😀b`);

    expect(result).toBe(`${'a'.repeat(798)}😀`);
  });

  it('stays idempotent when dropping a boundary emoji exposes trailing whitespace', () => {
    const result = normalizeSelectedFragment(`${'a'.repeat(798)} 😀`);

    expect(result).toBe('a'.repeat(798));
    expect(normalizeSelectedFragment(result)).toBe(result);
  });
});
