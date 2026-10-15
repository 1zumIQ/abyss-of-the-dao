import { useCallback, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type {
  CharacterRecord,
  PortraitAsset,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';
import { SearchHighlightProvider } from '@/shared/ui';
import { CharacterDetailContent } from './CharacterDetailContent';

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
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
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
        character={handoffCharacter}
        version="v51"
        favorite={false}
        showDesktopActions={false}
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

  it('renders without interaction callbacks for server-wrapper-safe route usage', () => {
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        showDesktopActions={false}
      />,
    );

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Add 林若悠 to favorites" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Share" })).not.toBeInTheDocument();
  });

  it('can render standalone-safe content without version or character link controls', () => {
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        showDesktopActions={false}
        showVersionSelect={false}
        linkCharacters={false}
      />,
    );

    expect(screen.queryByRole('combobox', { name: "Detail version" })).not.toBeInTheDocument();
    expect(screen.getByText('5.1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
    expect(screen.getByText(/相关人物：乔梦玉/)).toBeInTheDocument();
  });

  it('renders the complete alias list in the collapsible value', () => {
    const aliases = ['大周帝后', '凤仪宫主', '九天玄凤金红色凤袍', '人族共主', '凤族始祖'];

    render(
      <CharacterDetailContent
        character={{ ...lin, aliases }}
        version="v51"
        navigationCharacters={[lin]}
        favorite={false}
        showDesktopActions={false}
      />,
    );

    const visibleAliases = screen.getAllByText(aliases.join('、')).find((element) => (
      !element.closest('[aria-hidden="true"], [inert]')
    ));
    expect(visibleAliases).toBeVisible();
  });

  it('renders reusable character details with version, favorite, share, and links', async () => {
    const user = userEvent.setup();
    const onVersionChange = vi.fn();
    const onNavigate = vi.fn();
    const onToggleFavorite = vi.fn();

    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={onToggleFavorite}
        onVersionChange={onVersionChange}
        onNavigate={onNavigate}
      />,
    );

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', linPortrait.url);
    expect(screen.getByRole('combobox', { name: "Detail version" })).toHaveTextContent('5.1');
    const favoriteButton = screen.getByRole('button', { name: "Add 林若悠 to favorites" });
    expect(favoriteButton).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Share" })).toBeInTheDocument();

    await user.click(favoriteButton);
    expect(onToggleFavorite).toHaveBeenCalledWith('林若悠');

    const characterLink = screen.getByRole('link', { name: '乔梦玉' });
    expect(characterLink).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    await user.click(characterLink);
    expect(onNavigate).toHaveBeenCalledWith('乔梦玉');
  });

  it('resolves character aliases against lore titles through the shared popover', () => {
    const onNavigate = vi.fn();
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
        version: 'v51' as const,
        entry: {
          id: 89,
          category: '地点' as const,
          title: '东极青木域',
        },
      },
    };

    render(
      <CharacterDetailContent
        character={{ ...lin, rawText: '相关：东极青木域' }}
        version="v51"
        navigationCharacters={[lin, su]}
        favorite={false}
        onNavigate={onNavigate}
        onNavigateLoreLink={onNavigateLoreLink}
        loreLinks={[loreLink]}
      />,
    );

    const link = screen.getByRole('link', { name: '东极青木域' });
    expect(link).toHaveAttribute('href', loreLink.href);

    fireEvent.click(link);

    const popover = document.querySelector<HTMLElement>('dao-term-popover');
    expect(popover).not.toBeNull();
    expect(popover?.shadowRoot?.querySelector('[data-term-popover-title]')?.textContent).toBe('东极青木域');

    Array.from(popover?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? [])
      .find((button) => button.textContent?.includes('苏琉璃'))
      ?.click();
    popover?.shadowRoot?.querySelector<HTMLButtonElement>('[data-open-record]')?.click();

    expect(onNavigate).toHaveBeenCalledWith('苏琉璃');
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
  });

  it('renders a compact portrait switch for male characters with female variants', async () => {
    const user = userEvent.setup();
    const onPortraitVariantChange = vi.fn();

    render(
      <CharacterDetailContent
        character={han}
        version="v52"
        navigationCharacters={[han]}
        favorite={false}
        activePortraitVariant="female"
        sharePortraitVariant="female"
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
        character={lin}
        version="v52"
        navigationCharacters={[lin]}
        favorite={false}
      />,
    );

    expect(screen.queryByRole('switch', { name: "Use female portrait" })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: "Switch 立绘" })).not.toBeInTheDocument();
  });

  it('renders a default/special switch for characters with special portraits', async () => {
    const user = userEvent.setup();
    const onPortraitVariantChange = vi.fn();

    render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="special"
        sharePortraitVariant="special"
        onPortraitVariantChange={onPortraitVariantChange}
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSpecialPortrait.url);
    expect(screen.queryByRole('switch', { name: "Use female portrait" })).not.toBeInTheDocument();
    const specialSwitch = screen.getByRole('switch', { name: "Use special portrait" });
    expect(specialSwitch).toHaveTextContent('♀');
    expect(specialSwitch).toHaveTextContent('♥');
    expect(specialSwitch).toHaveAttribute('aria-checked', 'true');

    await user.click(specialSwitch);

    expect(onPortraitVariantChange).toHaveBeenCalledWith('male');
  });

  it.each([
    {
      label: 'female',
      character: han,
      switchName: 'Use female portrait',
      mainPortrait: hanMalePortrait,
      previewPortrait: hanFemalePortrait,
    },
    {
      label: 'special',
      character: su,
      switchName: 'Use special portrait',
      mainPortrait: suDefaultPortrait,
      previewPortrait: suSpecialPortrait,
    },
  ])('previews the $label portrait group on hover without committing', ({
    character,
    switchName,
    mainPortrait,
    previewPortrait,
  }) => {
    const onPortraitVariantChange = vi.fn();

    render(
      <CharacterDetailContent
        character={character}
        version="v52"
        navigationCharacters={[character]}
        favorite={false}
        activePortraitVariant="male"
        onPortraitVariantChange={onPortraitVariantChange}
      />,
    );

    const variantSwitch = screen.getByRole('switch', { name: switchName });
    fireEvent.pointerEnter(variantSwitch, { pointerType: 'mouse' });

    const preview = document.querySelector('.c-modal-portrait-preview');
    const previewedThumbnail = preview?.querySelector<HTMLImageElement>(
      '.c-modal-portrait-preview__item[data-active="true"] img',
    );
    expect(preview).toBeInTheDocument();
    expect(previewedThumbnail?.src).toContain(previewPortrait.url.split('/').at(-1));
    expect(screen.getByRole('img', { name: character.name })).toHaveAttribute(
      'src',
      mainPortrait.url,
    );
    expect(onPortraitVariantChange).not.toHaveBeenCalled();
  });

  it('renders numbered illustration buttons for characters with multiple default portraits', async () => {
    const user = userEvent.setup();
    const onPortraitIndexChange = vi.fn();

    render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={0}
        onPortraitIndexChange={onPortraitIndexChange}
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suDefaultPortrait.url);
    const buttons = screen.getAllByRole('button', { name: /portrait \d/ });
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');

    await user.click(buttons[1]);

    expect(onPortraitIndexChange).toHaveBeenCalledWith(1);
  });

  it('previews adjacent portraits on desktop hover without committing the main image', () => {
    const onPortraitIndexChange = vi.fn();

    render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={0}
        onPortraitIndexChange={onPortraitIndexChange}
      />,
    );

    const secondPortraitButton = screen.getByRole('button', { name: "portrait 2" });
    fireEvent.pointerEnter(secondPortraitButton, { pointerType: 'mouse' });

    const preview = document.querySelector('.c-modal-portrait-preview');
    const previewedThumbnail = preview?.querySelector<HTMLImageElement>(
      '.c-modal-portrait-preview__item[data-active="true"] img',
    );
    expect(preview).toBeInTheDocument();
    expect(previewedThumbnail?.src).toContain('su-default-2.webp');
    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute(
      'src',
      suDefaultPortrait.url,
    );
    expect(onPortraitIndexChange).not.toHaveBeenCalled();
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
        character={optInCharacter}
        version="v53"
        favorite={false}
        excludedPortraitThemes={new Set(['nai', 'real'])}
      />,
    );

    expect(screen.queryByRole('button', { name: "portrait 2" })).not.toBeInTheDocument();

    rerender(
      <CharacterDetailContent
        character={optInCharacter}
        version="v53"
        favorite={false}
        excludedPortraitThemes={new Set(['nai'])}
      />,
    );
    expect(screen.getAllByRole('button', { name: /portrait \d/ })).toHaveLength(2);

    rerender(
      <CharacterDetailContent
        character={optInCharacter}
        version="v53"
        favorite={false}
        excludedPortraitThemes={new Set()}
      />,
    );
    expect(screen.getAllByRole('button', { name: /portrait \d/ })).toHaveLength(3);
  });

  it('shows the indexed default portrait when an illustration is selected', () => {
    render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={1}
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSecondDefaultPortrait.url);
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
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={0}
      />,
    );

    fireEvent.pointerEnter(screen.getByRole('button', { name: "portrait 2" }), {
      pointerType: 'mouse',
    });
    expect(document.querySelector('.c-modal-portrait-preview')).toBeInTheDocument();

    rerender(
      <CharacterDetailContent
        character={han}
        version="v52"
        navigationCharacters={[han]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={0}
      />,
    );

    expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
  });

  it('keeps the outgoing portrait visible while the incoming one loads', () => {
    const { container, rerender } = render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={0}
      />,
    );

    rerender(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="male"
        activePortraitIndex={1}
      />,
    );

    const leaving = container.querySelector<HTMLImageElement>(
      `img[src="${suDefaultPortrait.url}"]`,
    );
    expect(leaving).toHaveAttribute('src', suDefaultPortrait.url);
    expect(leaving?.closest('[aria-hidden="true"]')).not.toBeNull();
    const incoming = screen.getByRole('img', { name: '苏千媚' });
    expect(incoming).toHaveAttribute('src', suSecondDefaultPortrait.url);
  });

  it('hides the index group while a single-asset variant is active', () => {
    render(
      <CharacterDetailContent
        character={su}
        version="v52"
        navigationCharacters={[su]}
        favorite={false}
        activePortraitVariant="special"
      />,
    );

    expect(screen.getByRole('img', { name: '苏千媚' })).toHaveAttribute('src', suSpecialPortrait.url);
    expect(screen.queryByRole('group', { name: "Switch 立绘" })).not.toBeInTheDocument();
  });

  it('renders shared fragment highlights and comments', async () => {
    const user = userEvent.setup();
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onVersionChange={vi.fn()}
        onNavigate={vi.fn()}
        shareLanding={{
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    const highlight = document.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');

    await user.click(within(highlight as HTMLElement).getByRole('button', { name: "View share comment" }));
    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });

  it('highlights the active search query across modal summary and markdown content', () => {
    const { container } = render(
      <SearchHighlightProvider query="林若悠 玉灵宫 空明幻体">
        <CharacterDetailContent
          character={lin}
          version="v51"
          navigationCharacters={[lin, qiao]}
          favorite={false}
          showDesktopActions={false}
        />
      </SearchHighlightProvider>,
    );

    expect(within(screen.getByRole('heading', { name: '林若悠' })).getByText('林若悠'))
      .toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('mark')).map((node) => node.textContent))
      .toEqual(expect.arrayContaining(['林若悠', '玉灵宫', '空明幻体']));
  });

  it('ignores shared fragment context from another version of the same character', () => {
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin]}
        favorite={false}
        shareLanding={{
          name: '林若悠',
          version: 'v49',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    expect(document.querySelector('.c-shared-fragment-highlight')).toBeNull();
    expect(screen.queryByRole('button', { name: "View share comment" })).not.toBeInTheDocument();
  });

  it('prefers the full shared fragment before suffix fallback when both are present', () => {
    render(
      <CharacterDetailContent
        character={{
          ...lin,
          rawText: ['## 角色信息', '传闻：玉灵宫圣女曾误入秘境', '**身份**：玉灵宫圣女', '**能力**：空明幻体'].join('\n'),
        }}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onVersionChange={vi.fn()}
        onNavigate={vi.fn()}
        shareLanding={{
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '身份：玉灵宫圣女',
          message: '这段很关键',
        }}
      />,
    );

    const highlight = document.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('身份：玉灵宫圣女');
  });

  it('falls back to highlighting legacy display-field suffixes while keeping share comments', async () => {
    const user = userEvent.setup();
    render(
      <CharacterDetailContent
        character={lin}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onVersionChange={vi.fn()}
        onNavigate={vi.fn()}
        shareLanding={{
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '功法/能力：空明幻体',
          message: 'A+B',
        }}
      />,
    );

    const highlight = document.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('空明幻体');

    await user.click(within(highlight as HTMLElement).getByRole('button', { name: "View share comment" }));
    expect(await screen.findByRole('status')).toHaveTextContent('A+B');
  });

  it('keeps a fallback highlight when later markdown blocks do not match', () => {
    render(
      <CharacterDetailContent
        character={{
          ...lin,
          rawText: ['**能力**：空明幻体', '', '相关人物：乔梦玉'].join('\n'),
        }}
        version="v51"
        navigationCharacters={[lin, qiao]}
        favorite={false}
        onToggleFavorite={vi.fn()}
        onVersionChange={vi.fn()}
        onNavigate={vi.fn()}
        shareLanding={{
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '功法/能力：空明幻体',
          message: 'A+B',
        }}
      />,
    );

    const highlight = document.querySelector('.c-shared-fragment-highlight');
    expect(highlight).not.toBeNull();
    expect(highlight).toHaveTextContent('空明幻体');
    expect(screen.getAllByRole('button', { name: "View share comment" })).toHaveLength(1);
  });

});
