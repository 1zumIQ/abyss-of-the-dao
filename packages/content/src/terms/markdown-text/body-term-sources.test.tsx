import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { buildVersionTermLinks } from '@daoyuan/content/terms/domain';

import { MarkdownSection } from '@daoyuan/content/terms/popover/markdown';

import { versionTermLinkSourcesInBody } from './index';

const characters = [
  { name: '林若悠', aliases: ['玉灵宫圣女'] },
  { name: '苏琉璃', aliases: ['东极青木域'] },
  { name: '韩立', aliases: ['A&B'] },
  { name: '宫银叶', aliases: ['青云步'] },
  { name: '墨大夫', aliases: [] },
];
const lore = [
  { id: 1, category: '地点' as const, title: '东极青木域', keys: ['青木域'] },
  { id: 2, category: '境界体系' as const, title: '炼气期', keys: ['炼气'] },
  { id: 3, category: '势力' as const, title: '玉灵宫', keys: [] },
  { id: 4, category: '物品' as const, title: '小混沌手镯', keys: ['手镯'] },
];
const sources = { characters, lore };

const body = [
  '玉灵宫圣女在**东极青木域**修行，已入炼气期。',
  '',
  '[墨大夫](https://example.com) 与 *宫银叶*',
  '',
  '| 名称 | 关系 |',
  '| --- | --- |',
  '| A&amp;B | 道友 |',
].join('\n');

/** The term links a body renders, in order, with what each opens to. */
function renderedTermLinks(value: string, linkSources: typeof sources) {
  const links = buildVersionTermLinks('v52', linkSources);
  const view = render(
    <MarkdownSection
      value={value}
      characterNames={[]}
      excludeNames={['林若悠']}
      characterLinks={links.characters}
      loreLinks={links.lore}
    />,
  );
  const rendered = screen.queryAllByRole('link')
    .filter((link) => !link.getAttribute('href')?.startsWith('https://'))
    .map((link) => ({ text: link.textContent, href: link.getAttribute('href') }));
  view.unmount();
  return rendered;
}

describe('version term link sources in a body', () => {
  it('keeps only the entries a body can link', () => {
    expect(versionTermLinkSourcesInBody('v52', body, sources)).toEqual({
      characters: [
        { name: '林若悠', aliases: ['玉灵宫圣女'] },
        { name: '苏琉璃', aliases: ['东极青木域'] },
        { name: '韩立', aliases: ['A&B'] },
        { name: '宫银叶', aliases: ['青云步'] },
      ],
      lore: [
        { id: 1, category: '地点', title: '东极青木域', keys: ['青木域'] },
        { id: 2, category: '境界体系', title: '炼气期', keys: ['炼气'] },
        { id: 3, category: '势力', title: '玉灵宫', keys: [] },
      ],
    });
  });

  it('renders the same term links as the whole version', () => {
    const narrowed = versionTermLinkSourcesInBody('v52', body, sources);
    const expected = renderedTermLinks(body, sources);

    expect(expected.length).toBeGreaterThan(0);
    expect(renderedTermLinks(body, narrowed)).toEqual(expected);
  });

  it('keeps every alternative of an ambiguous term', () => {
    const value = '远赴东极青木域';
    const narrowed = versionTermLinkSourcesInBody('v52', value, sources);
    const links = buildVersionTermLinks('v52', narrowed);
    const view = render(
      <MarkdownSection
        value={value}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={links.characters}
        loreLinks={links.lore}
      />,
    );
    try {
      fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));
      const popover = document.querySelector<HTMLElement>('dao-term-popover')!;
      const dialog = within(popover.shadowRoot as unknown as HTMLElement).getByRole('dialog');
      expect(dialog).toHaveTextContent('苏琉璃');
      expect(dialog).toHaveTextContent('东极青木域');
    } finally {
      view.unmount();
    }
  });

  it('keeps nothing for a body without terms', () => {
    expect(versionTermLinkSourcesInBody('v52', '无关的正文', sources)).toEqual({ characters: [], lore: [] });
  });
});
