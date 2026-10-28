/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import {
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/domain/dymod/contracts';

import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';

import { EntryModal } from './EntryModal';

beforeAll(async () => {
  // Compile the real Markdown renderer before DOM wait timers start.
  await import('@daoyuan/registry/ui/SafeMarkdown');
});

afterEach(() => { act(() => setClientLocale('en')); });

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const bodyImageUrl = 'https://workshop-content.example/body-only.webp';
const galleryImageUrl = 'https://workshop-content.example/entry-cover.webp';

function worldbookEntity() {
  return workshopDymodWorldbookEntitySchemaV1.parse({
    displayName: "Complete worldbook",
    worldbook: {
      id: 11,
      keys: ['道源', 'Tavern'],
      secondary_keys: ['次要范围'],
      comment: "Help for 写入前的补充",
      content: [
        '## 设定正文',
        '',
        '- 要点一',
        '',
        `![正文插图](${bodyImageUrl})`,
        '',
        '![外部图](https://example.com/external.webp)',
      ].join('\n'),
      constant: false,
      selective: true,
      insertion_order: 100,
      enabled: true,
      position: 'before_char',
      use_regex: true,
      extensions: {
        position: 0,
        exclude_recursion: false,
        display_index: 0,
        probability: 60,
        useProbability: true,
        depth: 4,
        selectiveLogic: 0,
        outlet_name: '',
        group: '',
        group_override: false,
        group_weight: 100,
        prevent_recursion: false,
        delay_until_recursion: false,
        scan_depth: null,
        match_whole_words: null,
        use_group_scoring: false,
        case_sensitive: null,
        automation_id: '',
        role: 0,
        vectorized: false,
        sticky: null,
        cooldown: null,
        delay: null,
        match_persona_description: false,
        match_character_description: true,
        match_character_personality: false,
        match_character_depth_prompt: true,
        match_scenario: false,
        match_creator_notes: false,
        triggers: ['normal', 'continue'],
        ignore_budget: false,
      },
    },
    images: [
      {
        url: galleryImageUrl,
        theme: '立绘',
        tags: ['portrait'],
        comment: '主设立绘',
      },
      {
        url: 'https://workshop-content.example/entry-alt.webp',
        theme: '夜景',
        tags: ['night'],
      },
    ],
  });
}

function modalDetail(
  document = worldbookEntity(),
): ConsumerReleaseEntryDetailPageV1 {
  return {
    presentation: 'modal',
    packageId,
    version,
    entryId,
    allowedImageUrls: [bodyImageUrl],
    asset: workshopModalAssetCodecV4.encode({
      type: 'workshop',
      packageId,
      version,
      entryId,
      entryType: 'worldbook',
      document,
    }),
  };
}

function sourceDetail(
  source: string,
  kind: 'worldbook' | 'character' | 'regex' | 'script' = 'worldbook',
): ConsumerReleaseEntryDetailPageV1 {
  return {
    presentation: 'source',
    packageId,
    version,
    entryId,
    kind,
    page: {
      offset: 0,
      source,
      totalLength: source.length,
      totalByteLength: new TextEncoder().encode(source).byteLength,
      nextOffset: null,
    },
  };
}

function renderModal(
  detail: ConsumerReleaseEntryDetailPageV1,
  overrides: Readonly<Partial<{
    entryLabel: string;
    onClose: () => void;
  }>> = {},
) {
  return render(
    <LocaleProvider><EntryModal
      detail={detail}
      detailOffsetCount={1}
      entryLabel={overrides.entryLabel}
      pending={false}
      onClose={overrides.onClose ?? vi.fn()}
      onPrevious={vi.fn()}
      onNext={vi.fn()}
    /></LocaleProvider>,
  );
}

describe('EntryModal', () => {
  it('renders worldbook content as Markdown with only allowlisted images', async () => {
    // Without entry images, omit modal media and show content directly; inline images retain the allowlist.
    const entity = { ...worldbookEntity(), images: [] };
    renderModal(modalDetail(entity));

    expect(screen.getByRole('dialog', { name: "Complete worldbook" })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { name: '设定正文' }),
    ).toBeInTheDocument();
    expect(screen.getByText('要点一')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '正文插图' }))
      .toHaveAttribute('src', bodyImageUrl);
    expect(screen.queryByRole('img', { name: '外部图' }))
      .not.toBeInTheDocument();
  });

  it('shows primary keywords directly and folds secondary settings', async () => {
    renderModal(modalDetail());

    expect(await screen.findByRole('heading', { name: "Complete worldbook" }))
      .toBeInTheDocument();
    expect(screen.getByText("Enabled")).toBeInTheDocument();
    expect(screen.getByText('道源')).toBeInTheDocument();

    fireEvent.click(screen.getByText("Detailed settings"));
    expect(screen.getByText('次要范围')).toBeVisible();
    expect(screen.getByText('60%')).toBeVisible();
  });

  it('presents entry images through the shared modal media', async () => {
    renderModal(modalDetail());

    const dialog = screen.getByRole('dialog', { name: "Complete worldbook" });
    expect(await within(dialog).findByRole('img', { name: '主设立绘' }))
      .toHaveAttribute('src', galleryImageUrl);

    const indexSwitch = within(dialog).getByRole('group', { name: 'Switch image' });
    fireEvent.click(within(indexSwitch).getByRole('button', { name: "image 2" }));
    expect(within(dialog).getByRole('img', { name: '夜景' }))
      .toHaveAttribute('src', 'https://workshop-content.example/entry-alt.webp');
  });

  it('keeps regex find/replace direct and folds scope settings', () => {
    const regexSource = JSON.stringify({
      id: '00000000-0000-4000-8000-000000000001',
      scriptName: '结构化正则',
      disabled: false,
      runOnEdit: false,
      findRegex: '/consumer/gi',
      trimStrings: [],
      replaceString: 'verified body',
      placement: [1, 2],
      substituteRegex: 0,
      minDepth: 0,
      maxDepth: 9,
      markdownOnly: true,
      promptOnly: false,
    });
    renderModal(sourceDetail(regexSource, 'regex'));

    expect(screen.getByRole('dialog', { name: '结构化正则' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '结构化正则' }))
      .toBeInTheDocument();
    expect(screen.getByText('/consumer/gi')).toBeInTheDocument();

    expect(screen.getByText("Enabled")).toBeInTheDocument();
    expect(screen.getByText("Markdown only")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Detailed settings"));
    expect(screen.getByText(/User input/)).toBeVisible();
    expect(screen.getByText('0 ~ 9')).toBeVisible();
  });

  it('shows script code, notes and data as inert text without running them', async () => {
    const globalProbe = globalThis as { __scriptRan?: boolean };
    const code = 'globalThis.__scriptRan = true;\nconsole.log("</script><img src=x onerror=alert(1)>");';
    const scriptSource = JSON.stringify({
      name: 'Round counter',
      enabled: false,
      content: code,
      info: '## Usage\n\nPress **Reset**.\n\n![tracker](https://example.com/t.webp)\n\n<b>raw</b>',
      button: { enabled: true, buttons: [{ name: 'Reset', visible: true }, { name: 'Debug', visible: false }] },
      data: { rounds: 3 },
      export_with: { data: true, button: false },
    });
    const { container } = renderModal(sourceDetail(scriptSource, 'script'));

    const dialog = screen.getByRole('dialog', { name: 'Round counter' });
    expect(within(dialog).getByText('Tavern Helper script')).toBeInTheDocument();
    expect(within(dialog).getByText('Disabled by default')).toBeInTheDocument();
    expect(within(dialog).getByText(/Workshop never runs it/u)).toBeInTheDocument();
    expect(await within(dialog).findByRole('heading', { name: 'Usage' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('img', { name: 'tracker' })).not.toBeInTheDocument();
    expect(container.ownerDocument.querySelector('b')).toBeNull();
    const codeBlock = within(dialog).getByText(/globalThis\.__scriptRan = true;/u);
    expect(codeBlock.tagName).toBe('CODE');
    expect(codeBlock.textContent).toBe(code);
    expect(container.ownerDocument.querySelector('script, iframe, img[src="x"]')).toBeNull();
    expect(globalProbe.__scriptRan).toBeUndefined();
    expect(within(dialog).getByText('Reset', { selector: 'li' })).toBeInTheDocument();
    expect(within(dialog).getByText('Debug · Hidden')).toBeInTheDocument();
    expect(within(dialog).getByText(/"rounds": 3/u)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByText('Detailed settings'));
    expect(within(dialog).getByText(entryId)).toBeVisible();
    expect(within(dialog).getByText('Include buttons in Tavern Helper exports').nextSibling)
      .toHaveTextContent('Off');
  });

  it('keeps an oversized script on the paged source view', () => {
    const detail = sourceDetail(JSON.stringify({ name: 'Large script' }), 'script');
    if (detail.presentation !== 'source') throw new TypeError('Expected source');
    renderModal({ ...detail, page: { ...detail.page, nextOffset: 1_024 } }, { entryLabel: 'Large script' });

    const dialog = screen.getByRole('dialog', { name: 'Large script' });
    expect(within(dialog).getByText(/Entry source/u)).toBeInTheDocument();
    expect(within(dialog).getByText('Tavern Helper script')).toBeInTheDocument();
  });

  it('falls back to the paged source view for oversized entries', () => {
    const detail = sourceDetail(JSON.stringify(worldbookEntity()));
    if (detail.presentation !== 'source') throw new TypeError('Expected source');
    renderModal(
      {
        ...detail,
        page: { ...detail.page, nextOffset: 1_024 },
      },
      { entryLabel: '超长条目' },
    );

    const dialog = screen.getByRole('dialog', { name: '超长条目' });
    expect(within(dialog).getByText(/Entry source/)).toBeInTheDocument();
    expect(within(dialog).getByText(/"displayName"/)).toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: "Complete worldbook" }))
      .not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: "Next section" }))
      .toBeInTheDocument();
  });

  it('uses the entry id as the accessible fallback title without a list label', () => {
    renderModal(sourceDetail('not valid JSON'));

    const dialog = screen.getByRole('dialog', { name: entryId });
    expect(within(dialog).getByRole('heading', { name: entryId }))
      .toBeInTheDocument();
  });

  it.each([
    ['en', 'Normal mode'],
    ['zh', '普通模式'],
  ] as const)('localizes the opening mode in the %s preview', (locale, modeLabel) => {
    act(() => setClientLocale(locale));
    renderModal({
      presentation: 'opening-preset', packageId, version, entryId,
      preset: {
        displayName: 'Moonlit start',
        scope: 'complete',
        values: {
          mode: 'normal',
          protagonist: {
            name: 'Traveler', identity: 'A wandering cultivator',
            techniques: [], fortunes: [],
          },
          companions: [],
          opening: { kind: 'generated', scene: 'A moonlit mountain path.' },
        },
      },
    });

    expect(screen.getByRole('dialog', { name: 'Moonlit start' })).toHaveTextContent(modeLabel);
  });

  it('requests close from the chrome close button and Escape', () => {
    const onClose = vi.fn();
    renderModal(modalDetail(), { onClose });

    fireEvent.click(screen.getByRole('button', { name: 'Close details' }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
