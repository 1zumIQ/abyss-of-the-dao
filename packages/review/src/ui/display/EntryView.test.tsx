/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type {
  ReviewSubmissionEntryRawTransport,
} from '@daoyuan/review/domain';

import { EntryView } from './EntryView';
import { messages } from './messages';

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);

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

/** The value listed under an entry fact's term. */
function fact(term: string): HTMLElement | undefined {
  const index = screen.getAllByRole('term').findIndex((element) => element.textContent === term);
  return index === -1 ? undefined : screen.getAllByRole('definition')[index];
}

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

function entryOf(
  type: ReviewSubmissionEntryRawTransport['type'],
  content: unknown,
): ReviewSubmissionEntryRawTransport {
  return { entryId, type, operation: 'add', content } as ReviewSubmissionEntryRawTransport;
}

const scriptOriginal = {
  name: '回合计数',
  enabled: true,
  content: 'export const rounds = 0;',
  info: '',
  button: { enabled: true, buttons: [] },
  data: {},
  export_with: { data: true, button: true },
};

describe('EntryView', () => {
  describe('worldbook entry', () => {
    function renderWorldbook(entity = worldbookEntity()) {
      return render(<EntryView entry={entryOf('worldbook', entity)} submissionId={submissionId} />);
    }

    it('names the entry and shows its activation badges', () => {
      renderWorldbook();

      expect(screen.getByRole('heading', { name: '雪原' })).toBeVisible();
      for (const badge of ['worldbookentrycontent.enable', 'worldbookentrycontent.alwaysActive', 'worldbookentrycontent.selective'] as const) {
        expect(screen.getByText(t(badge))).toBeVisible();
      }
    });

    it('lists its keywords, note, position and order as facts', () => {
      renderWorldbook();

      expect(fact(t('worldbookentrycontent.primaryKeywords'))).toHaveTextContent(/snow.*field/u);
      expect(fact(t('worldbookentrycontent.secondaryKeywords'))).toHaveTextContent('quiet');
      expect(fact(t('worldbookentrycontent.note'))).toHaveTextContent('覆盖雪原场景');
      expect(fact(t('worldbookentrycontent.insertionPosition')))
        .toHaveTextContent(t('worldbookpositionlabels.beforeCharacterDefinition'));
      expect(fact(t('worldbookentrycontent.insertionOrder'))).toHaveTextContent('100');
    });

    it('shows author content as inert text', () => {
      const view = renderWorldbook();

      expect(screen.getAllByText(/A quiet field of snow/u).length).toBeGreaterThan(0);
      // Author markup must never become live DOM.
      expect(view.container.querySelector('script')).toBeNull();
    });

    it('links each image thumbnail to its private preview in a new tab', () => {
      renderWorldbook();

      const preview = `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`;
      expect(screen.getByRole('img', { name: '雪原立绘' })).toHaveAttribute('src', preview);
      const link = screen.getByRole('link', { name: /雪原立绘/u });
      expect(link).toHaveAttribute('href', preview);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener');
    });

    it('offers the raw JSON and a link to the complete entry JSON', () => {
      renderWorldbook();

      expect(screen.getByText(t('reviewentryview.rawJson'))).toBeInTheDocument();
      expect(screen.getByRole('link', { name: t('reviewentryview.openCompleteEntryJson') }))
        .toHaveAttribute('href', `/workshop/api/review/submissions/${submissionId}/entries/${entryId}`);
    });

    it.each([
      [false, false],
      [true, false],
      [false, true],
    ] as const)('warns until both recursion protections are set (exclude=%s, prevent=%s)', (exclude, prevent) => {
      const entity = worldbookEntity();
      entity.worldbook.extensions.exclude_recursion = exclude;
      entity.worldbook.extensions.prevent_recursion = prevent;
      renderWorldbook(entity);

      expect(screen.getByText(t('worldbookentrycontent.enableRecursiveActivation'))).toBeVisible();
      expect(screen.queryByText(t('worldbookentrycontent.recursionDisabled'))).not.toBeInTheDocument();
      const on = t('worldbookentrycontent.on');
      const off = t('worldbookentrycontent.off');
      expect(fact(t('worldbookentrycontent.excludeRecursiveScan'))).toHaveTextContent(exclude ? on : off);
      expect(fact(t('worldbookentrycontent.preventRecursiveTriggering'))).toHaveTextContent(prevent ? on : off);
    });

    it('says recursion is disabled once both protections are set', () => {
      const entity = worldbookEntity();
      entity.worldbook.extensions.exclude_recursion = true;
      entity.worldbook.extensions.prevent_recursion = true;
      renderWorldbook(entity);

      expect(screen.getByText(t('worldbookentrycontent.recursionDisabled'))).toBeVisible();
      expect(screen.queryByText(t('worldbookentrycontent.enableRecursiveActivation'))).not.toBeInTheDocument();
    });
  });

  it('renders a character entry through the same entity shape', () => {
    render(<EntryView entry={entryOf('character', worldbookEntity({ constant: false }))} submissionId={submissionId} />);

    expect(screen.getByRole('heading', { name: '雪原' })).toBeVisible();
    expect(fact(t('worldbookentrycontent.insertionPosition')))
      .toHaveTextContent(t('worldbookpositionlabels.beforeCharacterDefinition'));
  });

  describe('regex entry', () => {
    it('shows only the state badges that are set', () => {
      render(<EntryView entry={entryOf('regex', regex)} submissionId={submissionId} />);

      expect(screen.getByRole('heading', { name: '清理空白' })).toBeVisible();
      expect(screen.getByText(t('worldbookentrycontent.disable'))).toBeVisible();
      expect(screen.getByText(t('regexentrycontent.runWhileEditing'))).toBeVisible();
      expect(screen.getByText(t('regexentrycontent.markdownOnly'))).toBeVisible();
      expect(screen.queryByText(t('regexentrycontent.promptOnly'))).not.toBeInTheDocument();
    });

    it('names where it applies and its depth range', () => {
      render(<EntryView entry={entryOf('regex', regex)} submissionId={submissionId} />);

      const appliesTo = fact(t('regexentrycontent.appliesTo'));
      expect(appliesTo).toHaveTextContent(t('regexplacementlabels.aiOutput'));
      expect(appliesTo).toHaveTextContent(t('regexplacementlabels.worldbook'));
      expect(fact(t('regexentrycontent.depthRange'))).toHaveTextContent(`${t('formatdepthrange.unlimited')} ~ 8`);
    });

    it('shows its find pattern as inert text', () => {
      const view = render(<EntryView entry={entryOf('regex', regex)} submissionId={submissionId} />);

      expect(screen.getByText(regex.findRegex)).toBeVisible();
      expect(view.container.querySelector('script')).toBeNull();
    });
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

    expect(screen.getByRole('heading', { name: 'Round counter' })).toBeVisible();
    const sources = screen.getAllByRole('code').map((element) => element.textContent);
    expect(sources).toContain(code);
    expect(sources.some((source) => /"rounds": 3/u.test(source ?? ''))).toBe(true);
    expect(screen.getByText(`Reset · ${translate(releasePresentationMessages, 'en', 'script_button_hidden')}`)).toBeVisible();
    // Author code must never become live DOM or run.
    expect(view.container.querySelector('script, iframe, img')).toBeNull();
    expect((globalThis as { __reviewScriptRan?: boolean }).__reviewScriptRan).toBeUndefined();
  });

  it('falls back to a visible raw JSON view when the content does not match the schema', () => {
    render(<EntryView entry={entryOf('worldbook', { bogus: true })} submissionId={submissionId} />);

    expect(screen.getByText(t('reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing'))).toBeVisible();
    expect(screen.getByText(/"bogus": true/u)).toBeVisible();
    expect(screen.queryByText(t('reviewentryview.rawJson'))).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: t('reviewentryview.openCompleteEntryJson') })).toBeVisible();
  });

  it('keeps author-controlled HTML and CSS inert in the raw JSON fallback', () => {
    const view = render(
      <EntryView
        entry={entryOf('worldbook', { html: '<img src=x onerror=alert(1)>', css: '</style><style>body{display:none}</style>' })}
        submissionId={submissionId}
      />,
    );

    expect(screen.getByText(/onerror=alert\(1\)/u)).toBeVisible();
    expect(screen.getByText(/body\{display:none\}/u)).toBeVisible();
    expect(view.container.querySelector('img, style, script')).toBeNull();
  });

  describe('in-place replacement', () => {
    function replacementOf(
      effect: Extract<ReviewSubmissionEntryRawTransport, { operation: 'replace' }>['effect'],
    ): ReviewSubmissionEntryRawTransport {
      return {
        entryId,
        contentVersion: 4,
        type: 'script',
        operation: 'replace',
        target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.round_counter' },
        patch: [{ op: 'replace', path: '/content', value: 'export const rounds = 1;' }],
        effect,
      };
    }

    it('reviews a script replacement as its patched code, inert', () => {
      const view = render(<EntryView entry={replacementOf({
        status: 'patched',
        ownerVersion: '5.2.0',
        original: scriptOriginal,
        result: { ...scriptOriginal, content: 'export const rounds = 1;' },
      })} submissionId={submissionId} />);

      expect(fact(t('replacemententry.operation'))).toHaveTextContent(t('replacemententry.inPlaceReplacement'));
      expect(fact(t('replacemententry.targetEntry'))).toHaveTextContent('daoyuan.script.round_counter');
      expect(fact(t('replacemententry.originalVersion'))).toHaveTextContent('5.2.0');
      expect(screen.getByLabelText(t('replacemententry.original'))).toHaveTextContent('export const rounds = 0;');
      expect(screen.getByLabelText(t('replacemententry.patched'))).toHaveTextContent('export const rounds = 1;');
      expect(screen.getAllByRole('code')).toContainEqual(expect.objectContaining({
        textContent: 'export const rounds = 1;',
      }));
      expect(view.container.querySelector('script, iframe')).toBeNull();
    });

    it('says when the patch changes nothing', () => {
      render(<EntryView entry={replacementOf({
        status: 'patched', ownerVersion: '5.2.0', original: scriptOriginal, result: scriptOriginal,
      })} submissionId={submissionId} />);

      expect(screen.getByText(t('replacemententry.noEffectiveChanges'))).toBeVisible();
    });

    it('names each issue of a patched result that is no valid entry', () => {
      render(<EntryView entry={replacementOf({
        status: 'patch-invalid',
        ownerVersion: '5.2.0',
        original: scriptOriginal,
        failure: { reason: 'content-invalid', issues: [{ pointer: '/enabled', message: 'Expected boolean' }] },
      })} submissionId={submissionId} />);

      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(t('replacemententry.contentInvalid'));
      expect(alert).toHaveTextContent('/enabled');
      expect(screen.queryByText(t('replacemententry.effectiveChanges'))).not.toBeInTheDocument();
    });
  });
});
