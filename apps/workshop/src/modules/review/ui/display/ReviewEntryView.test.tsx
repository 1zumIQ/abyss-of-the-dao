/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type {
  ReviewSubmissionEntryRawTransportV1,
} from '@/modules/review/domain';

import { ReviewEntryView } from './ReviewEntryView';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a03';

function worldbookEntity(
  overrides: Readonly<{
    comment?: string;
    constant?: boolean;
    enabled?: boolean;
    keys?: readonly string[];
    selective?: boolean;
  }> = {},
) {
  return {
    displayName: '雪原',
    worldbook: {
      id: 0,
      keys: overrides.keys ?? ['snow', 'field'],
      secondary_keys: ['quiet'],
      comment: overrides.comment ?? '覆盖雪原场景',
      content: 'A quiet field of snow.\n<script>alert(1)</script>',
      constant: overrides.constant ?? true,
      selective: overrides.selective ?? true,
      insertion_order: 100,
      enabled: overrides.enabled ?? true,
      position: 'before_char',
      use_regex: true,
      extensions: {
        position: 0,
        exclude_recursion: false,
        display_index: 0,
        probability: 100,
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
        match_character_description: false,
        match_character_personality: false,
        match_character_depth_prompt: false,
        match_scenario: false,
        match_creator_notes: false,
        triggers: [],
        ignore_budget: false,
      },
    },
    images: [{ assetId, theme: '雪原立绘', tags: [], comment: undefined }],
  };
}

function entryOf(
  type: ReviewSubmissionEntryRawTransportV1['type'],
  content: unknown,
): ReviewSubmissionEntryRawTransportV1 {
  return { entryId, type, content } as ReviewSubmissionEntryRawTransportV1;
}

describe('ReviewEntryView', () => {
  it('renders a worldbook entry with badges, keywords, facts, body, and images', () => {
    const view = render(
      <ReviewEntryView
        entry={entryOf('worldbook', worldbookEntity())}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原' })).toBeInTheDocument();
    expect(screen.getByText('启用')).toBeInTheDocument();
    expect(screen.getByText('常驻')).toBeInTheDocument();
    expect(screen.getByText('选择性')).toBeInTheDocument();
    expect(screen.getByText('snow')).toBeInTheDocument();
    expect(screen.getByText('quiet')).toBeInTheDocument();
    expect(screen.getByText('覆盖雪原场景')).toBeInTheDocument();
    expect(screen.getByText('角色定义之前')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();

    expect(screen.getAllByText(/A quiet field of snow/u).length)
      .toBeGreaterThan(0);
    expect(view.container.querySelector('script')).toBeNull();

    const thumbnail = screen.getByRole('img', { name: '雪原立绘' });
    expect(thumbnail).toHaveAttribute(
      'src',
      `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`,
    );
    const thumbnailLink = screen.getByRole('link', { name: /雪原立绘/u });
    expect(thumbnailLink).toHaveAttribute('target', '_blank');
    expect(thumbnailLink).toHaveAttribute('rel', 'noopener');

    expect(screen.getByText('原始 JSON')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '打开完整条目 JSON' }),
    ).toHaveAttribute(
      'href',
      `/workshop/api/review/submissions/${submissionId}/entries/${entryId}`,
    );
  });

  it('renders a character entry through the same entity shape', () => {
    render(
      <ReviewEntryView
        entry={entryOf('character', worldbookEntity({ constant: false }))}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原' })).toBeInTheDocument();
    expect(screen.getByText('角色定义之前')).toBeInTheDocument();
  });

  it('renders a regex entry with state badges, patterns, and placement labels', () => {
    const regex = {
      id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
      scriptName: '清理空白',
      disabled: true,
      runOnEdit: true,
      findRegex: '\\s+<script>alert(1)</script>',
      trimStrings: [],
      replaceString: ' ',
      placement: [2, 5],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: 8,
      markdownOnly: true,
      promptOnly: false,
    };
    const view = render(
      <ReviewEntryView
        entry={entryOf('regex', regex)}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '清理空白' })).toBeInTheDocument();
    expect(screen.getByText('停用')).toBeInTheDocument();
    expect(screen.getByText('编辑时运行')).toBeInTheDocument();
    expect(screen.getByText('仅 Markdown')).toBeInTheDocument();
    expect(screen.queryByText('仅提示词')).not.toBeInTheDocument();
    expect(screen.getByText(/AI 输出/u)).toBeInTheDocument();
    expect(screen.getByText(/世界书/u)).toBeInTheDocument();
    expect(screen.getByText(/不限 ~ 8/u)).toBeInTheDocument();
    expect(screen.getByText(regex.findRegex)).toBeInTheDocument();
    expect(view.container.querySelector('script')).toBeNull();
  });

  it('falls back to a visible raw JSON view when the content does not match the schema', () => {
    render(
      <ReviewEntryView
        entry={entryOf('worldbook', { bogus: true })}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText(/不符合当前结构/u)).toBeInTheDocument();
    expect(screen.getByText(/"bogus": true/u)).toBeInTheDocument();
    expect(screen.queryByText('原始 JSON')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '打开完整条目 JSON' }),
    ).toBeInTheDocument();
  });

  it('displays recursion warning badge and facts when recursion is enabled, and safe badge when disabled', () => {
    const enabledEntry = worldbookEntity();
    enabledEntry.worldbook.extensions.exclude_recursion = false;
    enabledEntry.worldbook.extensions.prevent_recursion = false;

    const { rerender } = render(
      <ReviewEntryView
        entry={entryOf('worldbook', enabledEntry)}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('开启递归激活')).toBeInTheDocument();
    expect(screen.getByText('排除递归扫描')).toBeInTheDocument();
    expect(screen.getByText('阻止递归触发')).toBeInTheDocument();

    const disabledEntry = worldbookEntity();
    disabledEntry.worldbook.extensions.exclude_recursion = true;
    disabledEntry.worldbook.extensions.prevent_recursion = true;

    rerender(
      <ReviewEntryView
        entry={entryOf('worldbook', disabledEntry)}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('递归已禁用')).toBeInTheDocument();
  });
});
