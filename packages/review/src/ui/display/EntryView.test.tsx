/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type {
  ReviewSubmissionEntryRawTransport,
} from '@daoyuan/review/domain';

import { EntryView } from './EntryView';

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
  type: ReviewSubmissionEntryRawTransport['type'],
  content: unknown,
): ReviewSubmissionEntryRawTransport {
  return { entryId, type, content } as ReviewSubmissionEntryRawTransport;
}

describe('EntryView', () => {
  it('renders a worldbook entry with badges, keywords, facts, body, and images', () => {
    const view = render(
      <EntryView
        entry={entryOf('worldbook', worldbookEntity())}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原' })).toBeInTheDocument();
    expect(screen.getByText("Enable")).toBeInTheDocument();
    expect(screen.getByText("Always active")).toBeInTheDocument();
    expect(screen.getByText("Selective")).toBeInTheDocument();
    expect(screen.getByText('snow')).toBeInTheDocument();
    expect(screen.getByText('quiet')).toBeInTheDocument();
    expect(screen.getByText('覆盖雪原场景')).toBeInTheDocument();
    expect(screen.getByText("Before character definition")).toBeInTheDocument();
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

    expect(screen.getByText("Raw JSON")).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: "Open complete entry JSON" }),
    ).toHaveAttribute(
      'href',
      `/workshop/api/review/submissions/${submissionId}/entries/${entryId}`,
    );
  });

  it('renders a character entry through the same entity shape', () => {
    render(
      <EntryView
        entry={entryOf('character', worldbookEntity({ constant: false }))}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '雪原' })).toBeInTheDocument();
    expect(screen.getByText("Before character definition")).toBeInTheDocument();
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
      <EntryView
        entry={entryOf('regex', regex)}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: '清理空白' })).toBeInTheDocument();
    expect(screen.getByText("Disable")).toBeInTheDocument();
    expect(screen.getByText("Run while editing")).toBeInTheDocument();
    expect(screen.getByText("Markdown only")).toBeInTheDocument();
    expect(screen.queryByText("Prompt only")).not.toBeInTheDocument();
    expect(screen.getByText(/AI output/ui)).toBeInTheDocument();
    expect(screen.getByText(/Worldbook/ui)).toBeInTheDocument();
    expect(screen.getByText(/Unlimited ~ 8/u)).toBeInTheDocument();
    expect(screen.getByText(regex.findRegex)).toBeInTheDocument();
    expect(view.container.querySelector('script')).toBeNull();
  });

  it('renders a script entry as inert code, buttons and data', () => {
    const code = 'globalThis.__reviewScriptRan = true;\n// </script><img src=x onerror=alert(1)>';
    const view = render(
      <EntryView
        entry={entryOf('script', {
          name: 'Round counter',
          enabled: true,
          content: code,
          info: '',
          button: { enabled: false, buttons: [{ name: 'Reset', visible: false }] },
          data: { rounds: 3 },
          export_with: { data: false, button: true },
        })}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Round counter' })).toBeInTheDocument();
    expect(screen.getByText('Enable')).toBeInTheDocument();
    expect(screen.getByText(/globalThis\.__reviewScriptRan/u, { selector: '.c-pub-content__source code' }).textContent)
      .toBe(code);
    expect(screen.getByText('Reset · Hidden')).toBeInTheDocument();
    expect(screen.getByText(/"rounds": 3/u, { selector: '.c-pub-content__source code' })).toBeInTheDocument();
    expect(view.container.querySelector('script, iframe, img')).toBeNull();
    expect((globalThis as { __reviewScriptRan?: boolean }).__reviewScriptRan).toBeUndefined();
  });

  it('falls back to a visible raw JSON view when the content does not match the schema', () => {
    render(
      <EntryView
        entry={entryOf('worldbook', { bogus: true })}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText(/cannot be previewed/u)).toBeInTheDocument();
    expect(screen.getByText(/"bogus": true/u)).toBeInTheDocument();
    expect(screen.queryByText("Raw JSON")).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: "Open complete entry JSON" }),
    ).toBeInTheDocument();
  });

  it('keeps author-controlled HTML and CSS inert in the raw JSON fallback', () => {
    const html = '<img src=x onerror=alert(1)>';
    const css = '</style><style>body{display:none}</style>';
    const view = render(
      <EntryView
        entry={entryOf('worldbook', { html, css })}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText(/onerror=alert\(1\)/u)).toBeInTheDocument();
    expect(screen.getByText(/body\{display:none\}/u)).toBeInTheDocument();
    expect(view.container.querySelector('img, style, script')).toBeNull();
  });

  it.each([
    [false, false],
    [true, false],
    [false, true],
  ] as const)('warns until both recursion protections are set (exclude=%s, prevent=%s)', (exclude, prevent) => {
    const entity = worldbookEntity();
    entity.worldbook.extensions.exclude_recursion = exclude;
    entity.worldbook.extensions.prevent_recursion = prevent;

    const { rerender } = render(
      <EntryView
        entry={entryOf('worldbook', entity)}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText('Enable recursive activation')).toBeVisible();
    expect(screen.queryByText('Recursion disabled')).not.toBeInTheDocument();
    expect(screen.getByText('Exclude recursive scan')).toBeVisible();
    expect(screen.getByText('Prevent recursive triggering')).toBeVisible();

    const protectedEntity = worldbookEntity();
    protectedEntity.worldbook.extensions.exclude_recursion = true;
    protectedEntity.worldbook.extensions.prevent_recursion = true;
    rerender(<EntryView entry={entryOf('worldbook', protectedEntity)} submissionId={submissionId} />);

    expect(screen.getByText('Recursion disabled')).toBeVisible();
    expect(screen.queryByText('Enable recursive activation')).not.toBeInTheDocument();
  });
});
