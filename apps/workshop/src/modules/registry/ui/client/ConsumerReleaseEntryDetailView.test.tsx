/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  ConsumerReleaseEntryDetailPageV1,
} from '@/modules/registry/domain/release-document-presentation';

import { ConsumerReleaseEntryDetailView } from './ConsumerReleaseEntryDetailView';

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const bodyImageUrl = 'https://workshop-content.example/body-only.webp';
const galleryImageUrl = 'https://workshop-content.example/entry-cover.webp';

function worldbookEntity() {
  return {
    displayName: '完整世界书',
    worldbook: {
      id: 11,
      keys: ['道源', 'Tavern'],
      secondary_keys: ['次要范围'],
      comment: '写入前的补充说明',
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
  };
}

function detailPage(source: string): ConsumerReleaseEntryDetailPageV1 {
  return {
    packageId,
    version,
    entryId,
    kind: 'worldbook',
    defaultEnabled: true,
    allowedImageUrls: [bodyImageUrl],
    page: {
      offset: 0,
      source,
      totalLength: source.length,
      totalByteLength: new TextEncoder().encode(source).byteLength,
      nextOffset: null,
    },
  };
}

function renderDetail(detail: ConsumerReleaseEntryDetailPageV1) {
  return render(
    <ConsumerReleaseEntryDetailView
      detail={detail}
      detailOffsetCount={1}
      pending={false}
      onPrevious={vi.fn()}
      onNext={vi.fn()}
    />,
  );
}

describe('ConsumerReleaseEntryDetailView', () => {
  it('renders worldbook content as Markdown with only allowlisted images', async () => {
    renderDetail(detailPage(JSON.stringify(worldbookEntity())));

    expect(
      await screen.findByRole('heading', { name: '设定正文' }),
    ).toBeInTheDocument();
    expect(screen.getByText('要点一')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '正文插图' }))
      .toHaveAttribute('src', bodyImageUrl);
    expect(screen.queryByRole('img', { name: '外部图' }))
      .not.toBeInTheDocument();
    expect(screen.getByText('图片：外部图')).toBeInTheDocument();
  });

  it('shows primary keywords directly and folds secondary settings', async () => {
    renderDetail(detailPage(JSON.stringify(worldbookEntity())));

    expect(await screen.findByRole('heading', { name: '完整世界书' }))
      .toBeInTheDocument();
    expect(screen.getByText('道源')).toBeInTheDocument();

    const settings = screen.getByText('详细设置').closest('details');
    expect(settings).not.toBeNull();
    expect(within(settings as HTMLElement).getByText('次要范围'))
      .toBeInTheDocument();
    expect(within(settings as HTMLElement).getByText('60%'))
      .toBeInTheDocument();
  });

  it('opens entry images in the lightbox', async () => {
    renderDetail(detailPage(JSON.stringify(worldbookEntity())));

    fireEvent.click(
      await screen.findByRole('button', { name: '主设立绘' }),
    );
    expect(screen.getByRole('dialog')).toHaveAccessibleName('主设立绘');
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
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
    renderDetail({
      ...detailPage(regexSource),
      kind: 'regex',
    });

    expect(screen.getByRole('heading', { name: '结构化正则' }))
      .toBeInTheDocument();
    expect(screen.getByText('/consumer/gi')).toBeInTheDocument();

    const settings = screen.getByText('详细设置').closest('details');
    expect(settings).not.toBeNull();
    expect(within(settings as HTMLElement).getByText(/用户输入/))
      .toBeInTheDocument();
    expect(within(settings as HTMLElement).getByText('0 ~ 9'))
      .toBeInTheDocument();
  });
});
