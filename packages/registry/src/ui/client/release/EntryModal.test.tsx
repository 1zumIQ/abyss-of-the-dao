/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import {
  workshopDymodWorldbookEntitySchemaV1,
} from '@daoyuan/domain/dymod/contracts';

import { modalMessages } from '@daoyuan/modal/messages';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';
import {
  entryKindLabelForLocale,
  regexPlacementLabelsForLocale,
} from '@daoyuan/registry/domain/presentation';
import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@daoyuan/registry/domain/release-document-presentation';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { registryMessages } from '@daoyuan/registry/messages';

import { EntryModal } from './EntryModal';

const t = (key: keyof typeof registryMessages.en, parameters?: MessageParameters) => (
  translate(registryMessages, 'en', key, parameters)
);
const modalT = (key: keyof typeof modalMessages.en, parameters?: MessageParameters) => (
  translate(modalMessages, 'en', key, parameters)
);
// Presentation labels come through the domain's public lookups; their catalog is not a package entry.
const scriptKindLabel = entryKindLabelForLocale('script', 'en');
const userInputPlacement = regexPlacementLabelsForLocale('en')[1]!;
const NEXT_SECTION = translate(workshopShellMessages, 'en', 'pagerlabels.nextSection');

beforeAll(async () => {
  // Compile the real Markdown renderer before DOM wait timers start.
  await import('@daoyuan/release-presentation/ui/SafeMarkdown');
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
    operation: 'add',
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

function replacementDetail(
  target: Readonly<{ packageId: string; entryId: string }>,
  patch: readonly object[],
  kind: 'worldbook' | 'character' | 'regex' | 'script' = 'regex',
): ConsumerReleaseEntryDetailPageV1 {
  const source = JSON.stringify({ target, patch }, null, 2);
  return {
    presentation: 'source',
    operation: 'replace',
    packageId,
    version,
    entryId,
    kind,
    target,
    page: {
      offset: 0,
      source,
      totalLength: source.length,
      totalByteLength: new TextEncoder().encode(source).byteLength,
      nextOffset: null,
    },
  };
}

function sourceBytes(source: string): number {
  return new TextEncoder().encode(source).byteLength;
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

/** A fact's value: the definition beside its term. The facts list pairs them only by position (no accessible hook). */
function factValue(scope: HTMLElement, term: string): Element | null {
  return within(scope).getByText(term).nextElementSibling;
}

const scriptCode = 'globalThis.__scriptRan = true;\nconsole.log("</script><img src=x onerror=alert(1)>");';
const scriptSource = JSON.stringify({
  name: 'Round counter',
  enabled: false,
  content: scriptCode,
  info: '## Usage\n\nPress **Reset**.\n\n![tracker](https://example.com/t.webp)\n\n<b>raw</b>',
  button: { enabled: true, buttons: [{ name: 'Reset', visible: true }, { name: 'Debug', visible: false }] },
  data: { rounds: 3 },
  export_with: { data: true, button: false },
});

function renderScript(): HTMLElement {
  renderModal(sourceDetail(scriptSource, 'script'));
  return screen.getByRole('dialog', { name: 'Round counter' });
}

function oversized(detail: ConsumerReleaseEntryDetailPageV1): ConsumerReleaseEntryDetailPageV1 {
  if (detail.presentation !== 'source') throw new TypeError('Expected source');
  return { ...detail, page: { ...detail.page, nextOffset: 1_024 } };
}

describe('EntryModal worldbook entries', () => {
  it('renders worldbook content as Markdown with only allowlisted images', async () => {
    // Without entry images, omit modal media and show content directly; inline images retain the allowlist.
    const entity = { ...worldbookEntity(), images: [] };
    renderModal(modalDetail(entity));

    expect(screen.getByRole('dialog', { name: 'Complete worldbook' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '设定正文' })).toBeInTheDocument();
    expect(screen.getByText('要点一')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '正文插图' })).toHaveAttribute('src', bodyImageUrl);
    expect(screen.queryByRole('img', { name: '外部图' })).not.toBeInTheDocument();
  });

  it('shows the enabled state and primary keywords directly', async () => {
    renderModal(modalDetail());

    expect(await screen.findByRole('heading', { name: 'Complete worldbook' })).toBeInTheDocument();
    expect(screen.getByText(t('enable'))).toBeInTheDocument();
    expect(screen.getByText('道源')).toBeVisible();
  });

  it('folds secondary keywords and trigger probability into detailed settings', async () => {
    renderModal(modalDetail());
    await screen.findByRole('heading', { name: 'Complete worldbook' });

    fireEvent.click(screen.getByText(t('detailed_settings')));

    expect(screen.getByText('次要范围')).toBeVisible();
    expect(screen.getByText('60%')).toBeVisible();
  });

  it('presents entry images through the shared modal media', async () => {
    renderModal(modalDetail());

    const dialog = screen.getByRole('dialog', { name: 'Complete worldbook' });
    expect(await within(dialog).findByRole('img', { name: '主设立绘' })).toHaveAttribute('src', galleryImageUrl);

    const image = modalT('image');
    const indexSwitch = within(dialog).getByRole('group', { name: modalT('switchImage', { kind: image }) });
    fireEvent.click(within(indexSwitch).getByRole('button', { name: modalT('numberedImage', { kind: image, index: 2 }) }));
    expect(within(dialog).getByRole('img', { name: '夜景' }))
      .toHaveAttribute('src', 'https://workshop-content.example/entry-alt.webp');
  });

  it('falls back to the paged source view for oversized entries', () => {
    renderModal(oversized(sourceDetail(JSON.stringify(worldbookEntity()))), { entryLabel: '超长条目' });

    const dialog = screen.getByRole('dialog', { name: '超长条目' });
    expect(dialog).toHaveTextContent(t('entry_source_value', { value1: formatBytes(sourceBytes(JSON.stringify(worldbookEntity())), 'en') }));
    expect(within(dialog).getByText(/"displayName"/u)).toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: 'Complete worldbook' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: NEXT_SECTION })).toBeInTheDocument();
  });

  it('uses the entry id as the accessible fallback title without a list label', () => {
    renderModal(sourceDetail('not valid JSON'));

    const dialog = screen.getByRole('dialog', { name: entryId });
    expect(within(dialog).getByRole('heading', { name: entryId })).toBeInTheDocument();
  });
});

describe('EntryModal regex entries', () => {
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

  it('shows the find pattern and badges directly', () => {
    renderModal(sourceDetail(regexSource, 'regex'));

    const dialog = screen.getByRole('dialog', { name: '结构化正则' });
    expect(within(dialog).getByRole('heading', { name: '结构化正则' })).toBeInTheDocument();
    expect(within(dialog).getByText('/consumer/gi')).toBeInTheDocument();
    expect(within(dialog).getByText(t('enable'))).toBeInTheDocument();
    expect(within(dialog).getByText(t('markdown_only'))).toBeInTheDocument();
  });

  it('folds placement and depth range into detailed settings', () => {
    renderModal(sourceDetail(regexSource, 'regex'));

    fireEvent.click(screen.getByText(t('detailed_settings')));

    expect(screen.getByText(new RegExp(userInputPlacement, 'u'))).toBeVisible();
    expect(screen.getByText('0 ~ 9')).toBeVisible();
  });
});

describe('EntryModal Tavern Helper scripts', () => {
  it('labels the script with its kind, default state and an inert-code notice', () => {
    const dialog = renderScript();

    expect(within(dialog).getByText(scriptKindLabel)).toBeInTheDocument();
    expect(within(dialog).getByText(t('disabled_by_default'))).toBeInTheDocument();
    expect(within(dialog).getByText(t('script_shown_as_text'))).toBeInTheDocument();
  });

  it('renders script notes as Markdown without remote images or raw HTML', async () => {
    const dialog = renderScript();

    expect(await within(dialog).findByRole('heading', { name: 'Usage' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('img')).not.toBeInTheDocument();
    // Raw HTML has no accessible trace when it is stripped, so probe for the element itself.
    expect(document.querySelector('b')).toBeNull();
  });

  it('shows script code as text without running it', () => {
    const globalProbe = globalThis as { __scriptRan?: boolean };
    const dialog = renderScript();

    expect(within(dialog).getByText(/globalThis\.__scriptRan = true;/u)).toHaveTextContent(scriptCode, { normalizeWhitespace: false });
    // An injected script or frame has no accessible role to query.
    expect(document.querySelector('script, iframe')).toBeNull();
    expect(globalProbe.__scriptRan).toBeUndefined();
  });

  it('lists the script buttons, marking hidden ones, and its data', () => {
    const dialog = renderScript();

    const buttons = within(dialog).getAllByRole('listitem').map((item) => item.textContent);
    expect(buttons).toEqual(['Reset', `Debug · ${t('script_button_hidden')}`]);
    expect(within(dialog).getByText(/"rounds": 3/u)).toBeInTheDocument();
  });

  it('folds the entry id and export settings into detailed settings', () => {
    const dialog = renderScript();

    fireEvent.click(within(dialog).getByText(t('detailed_settings')));

    expect(within(dialog).getByText(entryId)).toBeVisible();
    expect(factValue(dialog, t('script_export_buttons'))).toHaveTextContent(t('off'));
  });

  it('keeps an oversized script on the paged source view', () => {
    const source = JSON.stringify({ name: 'Large script' });
    renderModal(oversized(sourceDetail(source, 'script')), { entryLabel: 'Large script' });

    const dialog = screen.getByRole('dialog', { name: 'Large script' });
    expect(dialog).toHaveTextContent(t('entry_source_value', { value1: formatBytes(sourceBytes(source), 'en') }));
    expect(within(dialog).getByText(scriptKindLabel)).toBeInTheDocument();
  });
});

describe('EntryModal changes to existing entries', () => {
  const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.workshop_character_injection' };
  const patch = [{ op: 'replace', path: '/findRegex', value: '/patched/gi' }];

  it('names the target entry and its owner and shows the ordered patch as source', () => {
    const detail = replacementDetail(target, patch);
    renderModal(detail, { entryLabel: target.entryId });

    const dialog = screen.getByRole('dialog', { name: target.entryId });
    expect(within(dialog).getByRole('heading', { name: target.entryId })).toBeInTheDocument();
    expect(within(dialog).getByText(entryKindLabelForLocale('regex', 'en'))).toBeInTheDocument();
    expect(within(dialog).getByText(t('changes_an_existing_entry'))).toBeInTheDocument();
    expect(factValue(dialog, t('target_package'))).toHaveTextContent(target.packageId);
    expect(factValue(dialog, t('target_entry'))).toHaveTextContent(target.entryId);
    expect(factValue(dialog, t('entry_id'))).toHaveTextContent(entryId);
    if (detail.presentation !== 'source') throw new TypeError('Expected source');
    expect(dialog).toHaveTextContent(t('patch_value', { value1: formatBytes(detail.page.totalByteLength, 'en') }));
    expect(within(dialog).getByText(/"path": "\/findRegex"/u)).toBeInTheDocument();
  });

  it('shows no switch of its own and never the kind\'s structured summary', () => {
    renderModal(replacementDetail(target, patch));

    const dialog = screen.getByRole('dialog', { name: target.entryId });
    for (const state of ['enable', 'deactivate', 'enabled_by_default', 'disabled_by_default', 'find_regex'] as const) {
      expect(within(dialog).queryByText(t(state))).not.toBeInTheDocument();
    }
  });

  it('pages a long patch with its target still named', () => {
    renderModal(oversized(replacementDetail(
      { packageId: `mod:pub_v1_${'a'.repeat(32)}.characters`, entryId: 'entry_018f0000-0000-7000-8000-000000000009' },
      [{ op: 'replace', path: '/worldbook/content', value: '界'.repeat(16) }],
      'character',
    )));

    const dialog = screen.getByRole('dialog', { name: 'entry_018f0000-0000-7000-8000-000000000009' });
    expect(factValue(dialog, t('target_package'))).toHaveTextContent(`mod:pub_v1_${'a'.repeat(32)}.characters`);
    expect(within(dialog).getByRole('button', { name: NEXT_SECTION })).toBeInTheDocument();
  });
});

describe('EntryModal opening presets', () => {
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
});

describe('EntryModal closing', () => {
  it.each([
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: modalT('closeDetails') }))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
  ])('requests close from %s', (_way, close) => {
    const onClose = vi.fn();
    renderModal(modalDetail(), { onClose });

    close();

    expect(onClose).toHaveBeenCalledOnce();
  });
});
