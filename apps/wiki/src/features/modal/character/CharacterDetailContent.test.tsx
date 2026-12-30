import { messages as sharingCopy } from '@daoyuan/sharing/ui/messages';
import { useCallback, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, isInaccessible, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PortraitVariant } from '@daoyuan/content/character/domain';
import type { CharacterRecord, PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import { SearchHighlightProvider } from '@/shared/search/SearchHighlight';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { buildVersionTermLinks, type CharacterTermLinkSource } from '@daoyuan/content/terms/domain';
import { CharacterDetailContent } from "./CharacterDetailContent";
import { translate } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';

/** A builtin character's body links to its version's characters. */
function characterLinks(...characters: CharacterTermLinkSource[]) {
  return buildVersionTermLinks('v51', { characters, lore: [] }).characters;
}

function portrait(url: string) {
  return {
    url,
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

function image(asset: PortraitAsset, theme = 'default') {
  return { ...asset, theme, tags: [] };
}


const portraitSwitchName = translate(modalMessages, 'en', 'switchImage', {
  kind: translate(modalMessages, 'en', 'portrait'),
});
const linPortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/lin.webp');
const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '墨黑软发',
  personality: '天然呆',
  ability: '空明幻体',
  deeds: '误入上古穷奇巢穴',
  rawText: ['## 角色信息', '**姓名**：林若悠', '**身份**：玉灵宫圣女', '**能力**：空明幻体', '相关人物：乔梦玉'].join('\n'),
  images: [image(linPortrait)],
} satisfies CharacterRecord;

const qiaoPortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/qiao.webp');
const qiao = {
  ...lin,
  id: 2,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  affiliation: '阵天宗',
  rawText: '乔梦玉 阵天宗',
  images: [image(qiaoPortrait)],
} satisfies CharacterRecord;

const hanMalePortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-male.webp');
const hanFemalePortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/han-female.webp');
const han = {
  ...lin,
  id: 3,
  name: '韩立',
  aliases: [],
  affiliation: '散修',
  gender: '男',
  rawText: '韩立 散修',
  images: [image(hanMalePortrait), image(hanFemalePortrait, 'female')],
} satisfies CharacterRecord;

const suDefaultPortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/su-default.webp');
const suSecondDefaultPortrait = {
  ...portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/su-default-2.webp'),
  width: 600,
  height: 1_200,
};
const suSpecialPortrait = portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/su-special.webp');
const su = {
  ...lin,
  id: 4,
  name: '苏千媚',
  aliases: [],
  affiliation: '九尾天狐族',
  gender: '女',
  rawText: '苏千媚 九尾天狐族',
  images: [image(suDefaultPortrait), image(suSecondDefaultPortrait, 'winter'), image(suSpecialPortrait, 'special')],
} satisfies CharacterRecord;

function ActivePortraitHarness({ variant }: { variant: PortraitVariant }) {
  const [activePortraitUrl, setActivePortraitUrl] = useState('');
  const reportActivePortrait = useCallback((activePortrait: PortraitAsset) => {
    setActivePortraitUrl(activePortrait.url);
  }, []);

  return (
    <>
      <output data-testid="active-portrait-url">{activePortraitUrl}</output>
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant={variant}
        onActivePortraitChange={reportActivePortrait}
      />
    </>
  );
}

describe('CharacterDetailContent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the decoded gallery handoff thumbnail alongside the original portrait', () => {
    const handoffPortrait = portrait(
      'https://cdn.daoyuan.mayuworld.com/characters/images/v1/modal-handoff.webp',
    );
    const handoffCharacter = {
      ...lin,
      id: 101,
      name: '接管测试',
      images: [image(handoffPortrait)],
    } satisfies CharacterRecord;
    const decodedThumbnailUrl = '/_next/image?url=modal-handoff.webp&w=640&q=75';

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: handoffCharacter }}
        openingImage={{
          portrait: handoffPortrait,
          handoff: {
            sourceUrl: handoffPortrait.url,
            resourceUrl: decodedThumbnailUrl,
          },
        }}
      />,
    );

    const thumbnail = screen.getAllByRole('presentation', { hidden: true }).find((image) => (
      image.getAttribute('src') === decodedThumbnailUrl
    ));
    const original = screen.getByRole('img', { name: handoffCharacter.name });
    expect(thumbnail).toHaveAttribute('src', decodedThumbnailUrl);
    expect(original).toHaveAttribute('src', handoffPortrait.url);
  });

  it('keeps the clicked artwork until the detail portrait loads even with reduced motion', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const thumbnail = '/weekly-small.webp';
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: su }}
        openingImage={{
          portrait: suSecondDefaultPortrait,
          handoff: { sourceUrl: suSecondDefaultPortrait.url, resourceUrl: thumbnail },
        }}
      />,
    );

    const opening = screen.getAllByAltText('').find((image) => image.getAttribute('src') === thumbnail);
    const selected = screen.getByRole('img', { name: su.name });
    expect(opening).toBeVisible();
    expect(selected).toHaveAttribute('src', suDefaultPortrait.url);

    await act(async () => { fireEvent.load(selected); });
    expect(opening).not.toBeInTheDocument();
    expect(selected).toBeVisible();
  });

  it('renders without interaction callbacks for server-wrapper-safe route usage', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin, qiao)}
      />,
    );

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
  });

  it('can render standalone-safe content without version controls', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin, qiao)}
      />,
    );

    expect(screen.queryByRole('button', { name: "Detail version" })).not.toBeInTheDocument();
    expect(screen.getByText('5.1')).toBeInTheDocument();
  });

  it('renders every alias as a copy token in the facts panel', () => {
    const aliases = ['大周帝后', '凤仪宫主', '九天玄凤金红色凤袍', '人族共主', '凤族始祖'];

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: { ...lin, aliases } }}
        characterLinks={characterLinks(lin)}
      />,
    );

    expect(aliases.map((alias) => screen.getByRole('button', { name: `Copy alias ${alias}` }))).toHaveLength(aliases.length);
  });

  it('renders reusable character details with version and links', async () => {
    const user = userEvent.setup();
    const onVersionChange = vi.fn();
    const onNavigateCharacterLink = vi.fn();

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin, qiao)}
        onVersionChange={onVersionChange}
        onNavigateCharacterLink={onNavigateCharacterLink}
      />,
    );

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', linPortrait.url);
    expect(screen.getByRole('button', { name: "Detail version" })).toHaveTextContent('5.1');

    const characterLink = screen.getByRole('link', { name: '乔梦玉' });
    expect(characterLink).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    await user.click(characterLink);
    expect(onNavigateCharacterLink).toHaveBeenCalledWith(
      expect.objectContaining({ href: '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89' }),
      '乔梦玉',
    );
  });

  it('resolves character aliases against lore titles through the shared popover', () => {
    const onNavigateCharacterLink = vi.fn();
    const onNavigateLoreLink = vi.fn();
    const su = {
      ...qiao,
      id: 4,
      name: '苏琉璃',
      aliases: ['东极青木域'],
      rawText: '苏琉璃 东极青木域',
    } satisfies CharacterRecord;
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        entry: {
          category: '地点',
          title: '东极青木域',
        },
      },
    };

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: { ...lin, rawText: '相关：东极青木域' } }}
        characterLinks={characterLinks(lin, su)}
        onNavigateCharacterLink={onNavigateCharacterLink}
        onNavigateLoreLink={onNavigateLoreLink}
        loreLinks={[loreLink]}
      />,
    );

    const link = screen.getByRole('link', { name: '东极青木域' });
    expect(link).toHaveAttribute('href', loreLink.href);

    fireEvent.click(link);

    const shadowRoot = document.querySelector('dao-term-popover')?.shadowRoot;
    if (!shadowRoot) throw new Error('Expected the shared term dialog');
    const popover = within(shadowRoot as unknown as HTMLElement);
    expect(popover.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();

    fireEvent.click(popover.getByRole('button', { name: /苏琉璃/u }));
    fireEvent.click(popover.getByRole('button', { name: 'Open entry' }));

    expect(onNavigateCharacterLink).toHaveBeenCalledWith(
      expect.objectContaining({ href: '/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83' }),
      '东极青木域',
    );
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
  });

  it('renders a compact portrait switch for male characters with female variants', async () => {
    const user = userEvent.setup();
    const onPortraitVariantChange = vi.fn();

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: han }}
        characterLinks={characterLinks(han)}
        activePortraitVariant="female"
        onPortraitVariantChange={onPortraitVariantChange}
      />,
    );

    expect(screen.getByRole('img', { name: '韩立' })).toHaveAttribute('src', hanFemalePortrait.url);
    const portraitSwitch = screen.getByRole('switch', { name: "Use female portrait" });
    expect(portraitSwitch).toHaveTextContent('♂');
    expect(portraitSwitch).toHaveTextContent('♀');
    expect(portraitSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(portraitSwitch);

    expect(onPortraitVariantChange).toHaveBeenCalledWith('male');
  });

  it('does not render portrait switch controls for unsupported characters', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: lin }}
        characterLinks={characterLinks(lin)}
      />,
    );

    expect(screen.queryByRole('switch', { name: "Use female portrait" })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: portraitSwitchName })).not.toBeInTheDocument();
  });

  it('renders a default/special switch for characters with special portraits', async () => {
    const user = userEvent.setup();
    const onPortraitVariantChange = vi.fn();

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="special"
        onPortraitVariantChange={onPortraitVariantChange}
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSpecialPortrait.url);
    expect(screen.queryByRole('switch', { name: "Use female portrait" })).not.toBeInTheDocument();
    const specialSwitch = screen.getByRole('switch', { name: "Use special portrait" });
    expect(specialSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(specialSwitch);

    expect(onPortraitVariantChange).toHaveBeenCalledWith('male');
  });

  it('renders the provider thumbnail for a hovered group without selecting it', () => {
    const onPortraitVariantChange = vi.fn();
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="male"
        onPortraitVariantChange={onPortraitVariantChange}
      />,
    );

    fireEvent.pointerEnter(screen.getByRole('switch', { name: 'Use special portrait' }), {
      pointerType: 'mouse',
    });

    const preview = screen.getAllByAltText('').find((image) => (
      image.getAttribute('src')?.includes('su-special.webp')
    ));
    expect(preview).toBeInTheDocument();
    expect(screen.getByRole('img', { name: su.name })).toHaveAttribute('src', suDefaultPortrait.url);
    expect(onPortraitVariantChange).not.toHaveBeenCalled();
  });

  it('renders numbered illustration buttons for characters with multiple default portraits', async () => {
    const user = userEvent.setup();

    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="male"
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suDefaultPortrait.url);
    const buttons = screen.getAllByRole('button', { name: /portrait \d/ });
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');

    await user.click(buttons[1]);

    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSecondDefaultPortrait.url);
  });

  it('filters nai and real portraits independently before rendering controls', () => {
    const optInCharacter = {
      ...lin,
      id: 102,
      name: '图片偏好测试',
      images: [
        image(portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/default.webp')),
        image(portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/nai.webp'), 'nai'),
        image(portrait('https://cdn.daoyuan.mayuworld.com/characters/images/v1/real.webp'), 'real'),
      ],
    } satisfies CharacterRecord;
    const { rerender } = render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v53', character: optInCharacter }}
        excludedPortraitThemes={new Set(['nai', 'real'])}
      />,
    );

    expect(screen.queryByRole('button', { name: "portrait 2" })).not.toBeInTheDocument();

    rerender(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v53', character: optInCharacter }}
        excludedPortraitThemes={new Set(['nai'])}
      />,
    );
    expect(screen.getAllByRole('button', { name: /portrait \d/ })).toHaveLength(2);

    rerender(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v53', character: optInCharacter }}
        excludedPortraitThemes={new Set()}
      />,
    );
    expect(screen.getAllByRole('button', { name: /portrait \d/ })).toHaveLength(3);
  });

  it('reports the reset portrait after switching variants from a non-first image', () => {
    const { rerender } = render(<ActivePortraitHarness variant="male" />);
    const activePortrait = screen.getByTestId('active-portrait-url');
    expect(activePortrait).toHaveTextContent(suDefaultPortrait.url);

    fireEvent.click(screen.getByRole('button', { name: "portrait 2" }));
    expect(activePortrait).toHaveTextContent(suSecondDefaultPortrait.url);

    rerender(<ActivePortraitHarness variant="special" />);
    expect(activePortrait).toHaveTextContent(suSpecialPortrait.url);
  });

  it('clears a hover preview when in-modal navigation switches the character', () => {
    const { rerender } = render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="male"
      />,
    );

    fireEvent.pointerEnter(screen.getByRole('button', { name: "portrait 2" }), {
      pointerType: 'mouse',
    });
    const preview = screen.getAllByAltText('').find((image) => (
      image.getAttribute('src')?.includes('su-default-2.webp')
    ));
    expect(preview).toBeInTheDocument();

    rerender(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: han }}
        characterLinks={characterLinks(han)}
        activePortraitVariant="male"
      />,
    );

    expect(screen.queryAllByAltText('').some((image) => (
      image.getAttribute('src')?.includes('su-default-2.webp')
    ))).toBe(false);
  });

  it('keeps the outgoing portrait visible while the incoming one loads', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="male"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'portrait 2' }));

    // The outgoing portrait stays drawn for the crossfade, out of the accessibility tree.
    const leaving = [...screen.queryAllByRole('img', { hidden: true }), ...screen.queryAllByRole('presentation', { hidden: true })]
      .find((portrait) => portrait.getAttribute('src') === suDefaultPortrait.url);
    expect(isInaccessible(leaving!)).toBe(true);
    const incoming = screen.getByRole('img', { name: '苏千媚' });
    expect(incoming).toHaveAttribute('src', suSecondDefaultPortrait.url);
  });

  it('hides the index group while a single-asset variant is active', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v52', character: su }}
        characterLinks={characterLinks(su)}
        activePortraitVariant="special"
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSpecialPortrait.url);
    expect(screen.queryByRole('group', { name: portraitSwitchName })).not.toBeInTheDocument();
  });

  it('renders shared fragment highlights and comments', async () => {
    const user = userEvent.setup();
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin, qiao)}
        onVersionChange={vi.fn()}
        onNavigateCharacterLink={vi.fn()}
        shareLanding={{
          kind: 'character',
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    const highlight = screen.getByRole('mark');
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');

    await user.click(within(highlight).getByRole('button', { name: sharingCopy.en.viewShareComment }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });

  it('uses the localized default comment for a Chinese share without a custom message', async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider initialLocale="zh">
        <CharacterDetailContent
          entry={{ kind: 'builtin', version: 'v51', character: lin }}
          characterLinks={characterLinks(lin, qiao)}
          shareLanding={{ kind: 'character', name: '林若悠', version: 'v51', rev: 2, fragment: '身份：玉灵宫圣女' }}
        />
      </LocaleProvider>,
    );

    const highlight = screen.getByRole('mark');
    await user.click(within(highlight).getByRole('button', { name: sharingCopy.zh.viewShareComment }));
    expect(await screen.findByRole('status')).toHaveTextContent('这个人什么都没有说喵~');
    expect(screen.getByRole('status')).not.toHaveTextContent('This person has nothing to say');
  });

  it('highlights the active search query across modal summary and markdown content', () => {
    render(
      <SearchHighlightProvider query="林若悠 玉灵宫 空明幻体">
        <CharacterDetailContent
          entry={{ kind: 'builtin', version: 'v51', character: lin }}
          characterLinks={characterLinks(lin, qiao)}
        />
      </SearchHighlightProvider>,
    );

    expect(within(screen.getByRole('heading', { name: '林若悠' })).getByText('林若悠'))
      .toBeInTheDocument();
    expect(screen.getAllByRole('mark').map((node) => node.textContent))
      .toEqual(expect.arrayContaining(['林若悠', '玉灵宫', '空明幻体']));
  });

  it('ignores shared fragment context from another version of the same character', () => {
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin)}
        shareLanding={{
          kind: 'character',
          name: '林若悠',
          version: 'v49',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    expect(screen.queryByRole('mark')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: sharingCopy.en.viewShareComment })).not.toBeInTheDocument();
  });

  it('prefers the full shared fragment before suffix fallback when both are present', () => {
    render(
      <CharacterDetailContent
        entry={{
          kind: 'builtin',
          version: 'v51',
          character: {
            ...lin,
            rawText: ['## 角色信息', '传闻：玉灵宫圣女曾误入秘境', '**身份**：玉灵宫圣女', '**能力**：空明幻体'].join('\n'),
          },
        }}
        characterLinks={characterLinks(lin, qiao)}
        onVersionChange={vi.fn()}
        onNavigateCharacterLink={vi.fn()}
        shareLanding={{
          kind: 'character',
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    const highlight = screen.getByRole('mark');
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');
  });

  it('falls back to highlighting legacy display-field suffixes while keeping share comments', async () => {
    const user = userEvent.setup();
    render(
      <CharacterDetailContent
        entry={{ kind: 'builtin', version: 'v51', character: lin }}
        characterLinks={characterLinks(lin, qiao)}
        onVersionChange={vi.fn()}
        onNavigateCharacterLink={vi.fn()}
        shareLanding={{
          kind: 'character',
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '功法/能力：空明幻体',
          message: 'A+B',
        }}
      />,
    );

    const highlight = screen.getByRole('mark');
    expect(highlight).toHaveTextContent('空明幻体');

    await user.click(within(highlight).getByRole('button', { name: sharingCopy.en.viewShareComment }));
    expect(await screen.findByRole('status')).toHaveTextContent('A+B');
  });

  it('keeps a fallback highlight when later markdown blocks do not match', () => {
    render(
      <CharacterDetailContent
        entry={{
          kind: 'builtin',
          version: 'v51',
          character: {
            ...lin,
            rawText: ['**能力**：空明幻体', '', '相关人物：乔梦玉'].join('\n'),
          },
        }}
        characterLinks={characterLinks(lin, qiao)}
        onVersionChange={vi.fn()}
        onNavigateCharacterLink={vi.fn()}
        shareLanding={{
          kind: 'character',
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '功法/能力：空明幻体',
          message: 'A+B',
        }}
      />,
    );

    const highlight = screen.getByRole('mark');
    expect(highlight).toHaveTextContent('空明幻体');
    expect(screen.getAllByRole('button', { name: sharingCopy.en.viewShareComment })).toHaveLength(1);
  });

});
