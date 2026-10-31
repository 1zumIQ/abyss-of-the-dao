import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { visit } from 'unist-util-visit';
import { describe, expect, it } from 'vitest';

import {
  MARKDOWN_SEGMENT_TARGET_LENGTH,
  markdownSegmentBoundaries,
} from '@daoyuan/domain/dymod/markdown-segments';
import { inspectWorkshopMarkdownResources } from '@daoyuan/domain/dymod/resource-inspector';

import { transformMarkdownResourceReferences } from './markdown';

// The shipped whole-document pipeline, which frozen compiler profiles pin.
const wholeDocument = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkStringify, {
    bullet: '-',
    fences: true,
    listItemIndent: 'one',
    resourceLink: true,
  });

function range(position: Nodes['position']) {
  return position && {
    start: { line: position.start.line, column: position.start.column },
    end: { line: position.end.line, column: position.end.column },
  };
}

function inspectWhole(source: string) {
  const tree = wholeDocument.parse(source) as Root;
  const getDefinition = definitions(tree);
  const references: unknown[] = [];
  const rawHtmlRanges: unknown[] = [];
  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      references.push({ kind: node.type, destination: node.url, textRange: range(node.position) });
    } else if (node.type === 'linkReference' || node.type === 'imageReference') {
      const definition = getDefinition(node.identifier);
      if (definition) {
        references.push({
          kind: node.type === 'linkReference' ? 'link' : 'image',
          destination: definition.url,
          textRange: range(node.position),
        });
      }
    } else if (node.type === 'html') {
      rawHtmlRanges.push(range(node.position));
    }
  });
  return { references, rawHtmlRanges };
}

function transformWhole(source: string, url: string): string {
  const tree = wholeDocument.parse(source) as Root;
  const getDefinition = definitions(tree);
  let changed = false;
  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      node.url = url;
      changed = true;
    } else if (node.type === 'linkReference' || node.type === 'imageReference') {
      const definition = getDefinition(node.identifier);
      if (definition) {
        definition.url = url;
        changed = true;
      }
    }
  });
  return changed ? wholeDocument.stringify(tree) : source;
}

const URL = 'https://public.example/asset.webp';

function expectSameAsWholeDocument(source: string): void {
  expect(inspectWorkshopMarkdownResources(source)).toEqual(inspectWhole(source));
  const transformed = transformMarkdownResourceReferences({
    source,
    transformDestination: () => URL,
  }).source;
  expect(transformed).toBe(transformWhole(source, URL));
}

function padded(fragment: string): string {
  const filler = 'filler paragraph line\n\n';
  return filler.repeat(Math.ceil(MARKDOWN_SEGMENT_TARGET_LENGTH / filler.length)) + fragment;
}

const CONSTRUCTS_CROSSING_BLANK_LINES = [
  '```\nfence open\n\n![inside](assets/a.webp)\n\nstill code\n```\n\nafter\n',
  '```\nnever closed\n\n![inside](assets/a.webp)\n\nnot text\n',
  '~~~~\nlong\n~~~\n\n[inside](assets/a.webp)\n~~~~\n\nafter\n',
  '<!-- comment\n\n![inside](assets/a.webp)\n\nstill comment -->\n\nafter\n',
  '<!-- never closed\n\n![inside](assets/a.webp)\n\nmore\n',
  '<pre>\n\n![inside](assets/a.webp)\n\n</pre>\n\nafter\n',
  '<script>\n\n![inside](assets/a.webp)\n\n</script>\n\nafter\n',
  '<?php\n\n![inside](assets/a.webp)\n\n?>\n\nafter\n',
  '<![CDATA[\n\n![inside](assets/a.webp)\n\n]]>\n\nafter\n',
];

const LINE_SHAPES = [
  'plain words on a line',
  '这是一行中文内容，没有任何标记。',
  '![x](assets/a.webp)',
  'before ![x](assets/a.webp) after [y](assets/b.webp)',
  '[link](https://example.com/page)',
  'visit www.example.com or https://example.com now',
  'mail someone@example.com today',
  'ends with bang!',
  '1 not a list',
  'a.b:c!d?e',
  '*动作描写* 然后继续说话',
  '他说*轻声*地回答 **重要** 内容',
  '*他笑了。* 接着 `code` 和 ``a`b`` 结束',
  '[状态] 正常 [备注]',
  '*一* ![x](assets/a.webp) `二` [三](assets/b.webp)',
];

const NON_INERT_LINE_SHAPES = [
  '*opens emphasis on one line',
  'closes it on another*',
  '*lone opener then text',
  'text with lone *opener here',
  'text with lone closer* here',
  '*动作* 结尾有空格  ',
  '好*“标点”*好',
  '*a**b*',
  '***triple***',
  '* spaced *',
  '[label](unfinished',
  '[状态]: 不是定义',
  '[状态] 引用',
  '`code span opens',
  'and closes here`',
  '[label opens',
  'closes](assets/a.webp)',
  'hard break two spaces  ',
  'backslash break\\',
  'a | b',
  '--|--',
  '---',
  '===',
  '# heading',
  '> quote',
  '- item',
  '2. item',
  '    indented',
  '&amp; entity',
  '<div>html</div>',
];

/** A small deterministic generator; failures reproduce from the seed alone. */
function random(seed: number): (limit: number) => number {
  let state = seed | 0;
  return (limit) => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0;
    return (state >>> 0) % limit;
  };
}

function generatedDocument(seed: number): string {
  const next = random(seed);
  const parts: string[] = [];
  let length = 0;
  while (length < MARKDOWN_SEGMENT_TARGET_LENGTH * 3) {
    const roll = next(100);
    let part: string;
    if (roll < 45) {
      part = Array.from({ length: 1 + next(40) }, () => LINE_SHAPES[next(LINE_SHAPES.length)]).join('\n');
    } else if (roll < 75) {
      part = Array.from({ length: 1 + next(8) }, () => (
        next(3) === 0
          ? NON_INERT_LINE_SHAPES[next(NON_INERT_LINE_SHAPES.length)]
          : LINE_SHAPES[next(LINE_SHAPES.length)]
      )).join('\n');
    } else if (roll < 85) {
      part = `- item ${next(9)}\n\n  continued\n\n  ![nested](assets/a.webp)`;
    } else if (roll < 90) {
      part = `> quoted ${next(9)}`;
    } else if (roll < 94) {
      part = '| a | b |\n| - | - |\n| ![x](assets/a.webp) | c |';
    } else {
      part = CONSTRUCTS_CROSSING_BLANK_LINES[next(CONSTRUCTS_CROSSING_BLANK_LINES.length)]!.trimEnd();
    }
    parts.push(part);
    length += part.length;
  }
  // A long enough inert run gives the generator line boundaries to exercise.
  const run = Array.from(
    { length: MARKDOWN_SEGMENT_TARGET_LENGTH / 8 },
    () => LINE_SHAPES[next(LINE_SHAPES.length)],
  ).join('\n');
  parts.splice(next(parts.length), 0, run);
  return `${parts.join('\n\n')}\n`;
}

describe('segmented Markdown parsing', () => {
  it('leaves short documents to one whole parse', () => {
    expect(markdownSegmentBoundaries('![x](assets/a.webp)\n'.repeat(100))).toEqual([]);
  });

  it('bounds the parsed span of dense paragraphs and ordinary prose', () => {
    for (const source of [
      '![x](assets/a.webp)\n'.repeat(16_772),
      'The quick brown fox jumps over the lazy dog.\n'.repeat(60_000),
      '这是一段中文世界书内容。\n\n'.repeat(120_000),
    ]) {
      const offsets = [0, ...markdownSegmentBoundaries(source).map(({ offset }) => offset), source.length];
      const spans = offsets.slice(1).map((offset, index) => offset - offsets[index]!);
      expect(offsets.length).toBeGreaterThan(5);
      expect(Math.max(...spans)).toBeLessThan(MARKDOWN_SEGMENT_TARGET_LENGTH * 2);
    }
  });

  it('keeps one parse when a definition can affect distant text', () => {
    const source = `${padded('[portrait]')}\n\n[portrait]: assets/a.webp\n`;
    expect(markdownSegmentBoundaries(source)).toEqual([]);
    expectSameAsWholeDocument(source);
  });

  it('splits around definitions nothing else can name', () => {
    const body = '这是一行内容。\n\n'.repeat(MARKDOWN_SEGMENT_TARGET_LENGTH / 4);
    const isolated = `[姓名]: 张三\n\n${body}[年龄]: 三十\n\n[其他] ![x](assets/a.webp)\n`;
    expect(markdownSegmentBoundaries(isolated).length).toBeGreaterThan(0);
    expectSameAsWholeDocument(isolated);

    for (const named of [
      `[姓名]: 张三\n\n${body}[姓名]\n`,
      `[姓名]: 张三\n\n${body}[  姓名  ][]\n`,
      `[Name]: x\n\n${body}[name]: y\n`,
      `[a\nb]: x\n\n${body}[a b]\n`,
      `[a\\]]: x\n\n${body}[a\\]]\n`,
    ]) {
      expect(markdownSegmentBoundaries(named)).toEqual([]);
    }
  });

  it('serializes earlier segments when only a late destination changes', () => {
    const source = padded('- item\n\n*emphasis* and text\n\n![x](assets/a.webp)\n');
    expect(markdownSegmentBoundaries(source).length).toBeGreaterThan(0);
    expectSameAsWholeDocument(source);
  });

  it('keeps splitting paragraphs whose delimiters pair within each line', () => {
    const lines = '*动作* 这是一行内容 `code` [备注]\n'.repeat(MARKDOWN_SEGMENT_TARGET_LENGTH / 8);
    expect(markdownSegmentBoundaries(lines).length).toBeGreaterThan(0);
    expectSameAsWholeDocument(lines);
  });

  it('reports each kind that uses a shared definition', () => {
    const kinds: string[] = [];
    transformMarkdownResourceReferences({
      source: '[a][d] ![b][d]\n\n[d]: assets/a.webp\n',
      transformDestination(_destination, kind) {
        kinds.push(kind);
        return null;
      },
    });
    expect(kinds).toEqual(['link', 'image']);
  });

  it('never splits a paragraph holding a construct that can span its lines', () => {
    const inert = 'plain words on a line\n'.repeat(MARKDOWN_SEGMENT_TARGET_LENGTH / 16);
    for (const paragraph of [
      `*open\n${inert}close*\n`,
      `\`open\n${inert}close\`\n`,
      `[open\n${inert}close](assets/a.webp)\n`,
    ]) {
      expect(markdownSegmentBoundaries(paragraph)).toEqual([]);
    }
  });

  it.each(CONSTRUCTS_CROSSING_BLANK_LINES)('matches a whole parse across %j', (construct) => {
    const inert = 'plain words on a line\n\n'.repeat(MARKDOWN_SEGMENT_TARGET_LENGTH / 8);
    expectSameAsWholeDocument(padded(`${construct}\n${inert}`));
    expectSameAsWholeDocument(padded(construct.replace('\n\n', `\n\n${inert}`)));
  });

  it('keeps sibling list items and their looseness together', () => {
    const items = '- ![x](assets/a.webp)\n\n'.repeat(MARKDOWN_SEGMENT_TARGET_LENGTH / 8);
    expectSameAsWholeDocument(items);
    expectSameAsWholeDocument(`${items}after the list\n\n1. ordered\n\n${items}`);
  });

  it('reports line numbers and columns of the whole document', () => {
    const source = padded('text ![x](assets/a.webp)\n\n<div>html</div>\n');
    expect(markdownSegmentBoundaries(source).length).toBeGreaterThan(0);
    const inspection = inspectWorkshopMarkdownResources(source);
    const lines = source.split('\n');
    const line = lines.findIndex((value) => value.startsWith('text ')) + 1;
    expect(inspection.references[0]?.textRange?.start).toEqual({ line, column: 6 });
    expect(inspection.rawHtmlRanges[0]?.start.line).toBe(line + 2);
  });

  it('returns an unchanged source verbatim when nothing is rewritten', () => {
    const source = padded('*not normalized*   \n\n\n\n* * *\n');
    expect(transformMarkdownResourceReferences({
      source,
      transformDestination: () => null,
    })).toEqual({ source, changed: false });
  });

  it.each(Array.from({ length: 12 }, (_, seed) => seed + 1))(
    'matches a whole parse for generated document %i',
    (seed) => {
      expectSameAsWholeDocument(generatedDocument(seed));
    },
  );
});
