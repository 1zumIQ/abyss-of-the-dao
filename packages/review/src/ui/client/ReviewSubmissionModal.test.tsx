/** @vitest-environment jsdom */

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { entryFieldLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';
import { formatBytes } from '@daoyuan/ui/format-bytes';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { reviewDisplayMessages } from '@daoyuan/review/testing/messages';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import type {
  ReviewSubmissionEntryRawTransport,
} from '@daoyuan/review/domain';

import {
  ReviewSubmissionModal,
  type ReviewSubmissionModalDetail,
} from './ReviewSubmissionModal';
import { messages } from './messages';

// Shiki colours the code some time after it shows, which plain code does not wait for.
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightCodeTokens: () => Effect.never }));

const t = (key: keyof typeof messages.en) => translate(messages, 'en', key);
const display = (key: keyof typeof reviewDisplayMessages.en) => translate(reviewDisplayMessages, 'en', key);
const preview = (key: keyof typeof releasePresentationMessages.en) => translate(releasePresentationMessages, 'en', key);
const field = (pointer: string) => entryFieldLabel(pointer, 'en');
/** The code a viewer shows; its tokens split it into runs. */
const codeOf = (name: string) => within(screen.getByRole('group', { name })).getByRole('code').textContent;

const worldbook = createDymodTestWorldbook();
const worldbookRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_worldbook_1',
  type: 'worldbook',
  operation: 'add',
  content: {
    displayName: '雪原世界书',
    worldbook: {
      ...worldbook, id: 12, keys: ['雪原'], content: '正文内容', insertion_order: 10,
      extensions: { ...worldbook.extensions, exclude_recursion: true, prevent_recursion: true, useProbability: false },
    },
    images: [],
  },
};

const regexRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_regex_1',
  type: 'regex',
  operation: 'add',
  content: {
    id: '01890d57-0000-4000-8000-000000000001',
    scriptName: '修饰脚本',
    disabled: false,
    runOnEdit: false,
    findRegex: '/a/g',
    trimStrings: [],
    replaceString: 'b',
    placement: [1],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: true,
    promptOnly: false,
  },
};

const scriptRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_script_1',
  type: 'script',
  operation: 'add',
  content: {
    name: '回合计数',
    enabled: false,
    content: 'export const rounds = 0;',
    info: '',
    button: { enabled: true, buttons: [{ name: '重置', visible: true }] },
    data: {},
    export_with: { data: true, button: true },
  },
};

const invalidRaw: ReviewSubmissionEntryRawTransport = {
  contentVersion: 2,
  entryId: 'entry_invalid_1',
  type: 'worldbook',
  operation: 'add',
  content: { unexpected: 'shape' },
};

type Json = Extract<ReviewSubmissionEntryRawTransport, { operation: 'add' }>['content'];

const worldbookOriginal = (worldbookRaw as Extract<ReviewSubmissionEntryRawTransport, { operation: 'add' }>).content as {
  displayName: string;
  worldbook: { [key: string]: Json };
  images: Json[];
};

/** A replacement of a built-in Worldbook entry that rewrites its content. */
function replacementRaw(
  effect: Extract<ReviewSubmissionEntryRawTransport, { operation: 'replace' }>['effect'],
): ReviewSubmissionEntryRawTransport {
  return {
    contentVersion: 4,
    entryId: 'entry_replacement_1',
    type: 'worldbook',
    operation: 'replace',
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' },
    patch: [{ op: 'replace', path: '/worldbook/content', value: '新的正文' }],
    effect,
  };
}

const patchedWorldbook = {
  ...worldbookOriginal,
  worldbook: { ...worldbookOriginal.worldbook, content: '新的正文' },
  // The target keeps its published image; Review names it without loading it.
  images: [{ url: 'https://assets.example.test/snow.webp', theme: '雪景', tags: [] }],
};

function entryDetail(raw: ReviewSubmissionEntryRawTransport): ReviewSubmissionModalDetail {
  return { kind: 'entry', raw };
}

/** The modal loading an entry, unless the test gives its detail. */
function modal(props: Partial<ComponentProps<typeof ReviewSubmissionModal>>) {
  return (
    <ReviewSubmissionModal assetPreviewById={new Map()} detail={null} failed={false} onClose={() => {}}
      onRetry={() => {}} submissionId="01890d57-02d8-7cc1-98a1-123456789a01" title="entry_worldbook_1"
      work={{ packageId: 'dlc:daoyuan.snow', name: '雪原', version: '1.0.0', cover: null }} {...props} />
  );
}

describe('ReviewSubmissionModal', () => {
  it('states the text and injection settings of a worldbook entry and links its raw source', () => {
    render(modal({ detail: entryDetail(worldbookRaw), title: '雪原世界书' }));

    const dialog = screen.getByRole('dialog', { name: '雪原世界书' });
    expect(within(dialog).getByText(preview('injection_settings')).closest('summary')).toHaveTextContent(preview('injection_not_recursive'));
    expect(within(dialog).getAllByText('正文内容')[0]).toBeVisible();
    expect(within(dialog).getByRole('link', { name: t('entrymodalbody.openCompleteEntryJson') })).toHaveAttribute(
      'href',
      expect.stringContaining('/entries/entry_worldbook_1'),
    );
  });

  it.each([
    ['worldbook', 'update'],
    ['character', 'plot'],
  ] as const)('shows the %s MVU scope separately from the submitted name', (type, mvuScope) => {
    const detail = entryDetail({
      ...worldbookRaw, type, contentVersion: 5, content: { ...worldbookOriginal, mvuScope },
    });
    render(modal({ detail }));
    const dialog = within(screen.getByRole('dialog', { name: worldbookOriginal.displayName }));
    fireEvent.click(dialog.getByText(preview('injection_settings')));
    expect(dialog.getByText(display(`fields.mvuScope.${mvuScope}`))).toBeVisible();
  });

  it('shows the whole pattern of a regex entry', () => {
    render(modal({ detail: entryDetail(regexRaw), title: '修饰脚本' }));

    expect(screen.getByRole('dialog', { name: '修饰脚本' })).toBeVisible();
    expect(codeOf(field('/findRegex'))).toBe('/a/g');
  });

  it('renders a script entry as an inert structured modal', () => {
    render(modal({ detail: entryDetail(scriptRaw), title: 'entry_script_1' }));

    const dialog = screen.getByRole('dialog', { name: '回合计数' });
    expect(within(dialog).getByText(entryKindLabel('script', 'en'))).toBeVisible();
    expect(within(dialog).getByText(preview('disabled_by_default'))).toBeVisible();
    expect(codeOf(field('/content'))).toBe('export const rounds = 0;');
    expect(within(dialog).getByText('重置')).toBeVisible();
    expect(within(dialog).getByRole('link', { name: t('entrymodalbody.openCompleteEntryJson') }))
      .toHaveAttribute('href', expect.stringContaining('/entries/entry_script_1'));
  });

  it('states the real size of a style it shows only the beginning of', () => {
    const section = { kind: 'style', path: 'styles/large.css', preview: 'a{}', sourceByteLength: 200 * 1024, truncated: true } as const;
    render(modal({ detail: { kind: 'style', section } as ReviewSubmissionModalDetail }));

    const viewer = screen.getByRole('group', { name: 'styles/large.css' });
    expect(viewer).toHaveTextContent(formatBytes(200 * 1024, 'en'));
    expect(within(viewer).queryByRole('button', { name: translate(uiMessages, 'en', 'copy') })).not.toBeInTheDocument();
  });

  it.each(['worldbook', 'character'] as const)('offers the exact text of a %s beside its Markdown reading', (type) => {
    const content = { ...worldbookOriginal, worldbook: { ...worldbookOriginal.worldbook, content: '<!-- secret -->[safe](https://evil.example)' } };
    render(modal({ detail: entryDetail({ ...worldbookRaw, type, operation: 'add', content }) }));

    fireEvent.click(screen.getByText(display('exacttext.content')));
    expect(codeOf('Markdown')).toBe('<!-- secret -->[safe](https://evil.example)');
  });

  it('offers no exact text beside a text long enough to show as its source', () => {
    const content = { ...worldbookOriginal, worldbook: { ...worldbookOriginal.worldbook, content: '界'.repeat(40_000) } };
    render(modal({ detail: entryDetail({ ...worldbookRaw, operation: 'add', content }) }));

    expect(codeOf(field('/worldbook/content'))).toHaveLength(40_000);
    expect(screen.queryByText(display('exacttext.content'))).not.toBeInTheDocument();
  });

  it('falls back to the read-only entry view when the content does not match the schema', () => {
    render(modal({ detail: entryDetail(invalidRaw), title: 'entry_invalid_1' }));

    expect(screen.getByText(/"unexpected": "shape"/u)).toBeVisible();
    expect(screen.getByRole('link', { name: t('entrymodalbody.openCompleteEntryJson') }))
      .toHaveAttribute('href', expect.stringContaining('/entries/entry_invalid_1'));
  });

  it.each([
    ['a scope before EC 5', { ...worldbookOriginal, mvuScope: 'plot' }],
    ['published images reserved for a patched result', patchedWorldbook],
  ] as const)('shows raw JSON for an EC 4 addition with %s', (_reason, content) => {
    render(modal({ detail: entryDetail({ ...worldbookRaw, contentVersion: 4, content }) }));
    expect(screen.getByText(display('reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing'))).toBeVisible();
    expect(screen.getByText(/"displayName": "雪原世界书"/u)).toBeVisible();
  });

  it('shows an in-place replacement by its target, effective changes and patched entry', () => {
    render(modal({
      detail: entryDetail(replacementRaw({
        status: 'patched',
        ownerVersion: '5.2.0',
        original: { ...worldbookOriginal, images: [{ url: 'https://assets.example.test/snow.webp', theme: '雪景', tags: [] }] },
        result: patchedWorldbook,
      })),
      title: 'entry_replacement_1',
    }));

    const dialog = screen.getByRole('dialog', { name: worldbookOriginal.displayName });
    expect(within(dialog).getByText(preview('changes_an_existing_entry'))).toBeVisible();
    expect(within(dialog).getByText('daoyuan.worldbook.snow_field')).toBeVisible();
    expect(within(dialog).getByText('daoyuan.core')).toBeVisible();
    expect(within(dialog).getByText('5.2.0')).toBeVisible();
    // The one effective change, from the original to the patched body as a line diff.
    expect(within(dialog).getByText('/worldbook/content')).toBeVisible();
    expect(within(dialog).getByText(display('replacemententry.fieldCountOne'))).toBeVisible();
    const lines = within(dialog).getByRole('group', { name: translate(uiMessages, 'en', 'lineChanges') });
    expect(lines).toHaveTextContent('−正文内容');
    expect(lines).toHaveTextContent('+新的正文');
    expect(within(dialog).getByRole('heading', { name: display('replacemententry.patchedEntry') })).toBeVisible();
    expect(within(dialog).getByRole('link', { name: t('entrymodalbody.openCompleteEntryJson') }))
      .toHaveAttribute('href', expect.stringContaining('/entries/entry_replacement_1'));
  });

  it('names the kind of a replacement and the mode of a preset in the language of the page', () => {
    const { rerender } = render(
      <LocaleProvider initialLocale="zh">
        {modal({ detail: entryDetail(replacementRaw({ status: 'original-unavailable' })) })}
      </LocaleProvider>,
    );
    expect(within(screen.getByRole('dialog')).getByText(entryKindLabel('worldbook', 'zh'))).toBeVisible();

    const preset = { displayName: '雪原开局', scope: 'complete', values: { mode: 'simple', protagonist: { name: '林青' } } } as const;
    rerender(
      <LocaleProvider initialLocale="zh">
        {modal({ detail: { kind: 'opening-preset', entryId: 'entry_preset_1', preset } })}
      </LocaleProvider>,
    );
    expect(within(screen.getByRole('dialog')).getByText(translate(releasePresentationMessages, 'zh', 'full_opening_value_mode', {
      value1: openingModeLabel(preset.values.mode, 'zh'),
    }))).toBeVisible();
  });

  it('states an unavailable original and lists only the patch, never as the result', () => {
    render(modal({ detail: entryDetail(replacementRaw({ status: 'original-unavailable' })) }));

    const dialog = screen.getByRole('dialog', { name: preview('changes_an_existing_entry') });
    expect(within(dialog).getByText(display('replacemententry.originalUnavailable'))).toBeVisible();
    expect(within(dialog).getByText(display('replacemententry.unavailable'))).toBeVisible();
    expect(within(dialog).queryByText(display('replacemententry.effectiveChanges'))).not.toBeInTheDocument();
    expect(within(dialog).queryByText(display('replacemententry.patchedEntry'))).not.toBeInTheDocument();
    expect(within(dialog).getByText(/"path": "\/worldbook\/content"/u)).toBeVisible();
  });

  it('explains a patch that does not apply to the original', () => {
    render(modal({
      detail: entryDetail(replacementRaw({
        status: 'patch-invalid',
        ownerVersion: '5.2.0',
        original: worldbookOriginal,
        failure: {
          reason: 'operation-failed',
          operationIndex: 0,
          pointer: '/worldbook/content',
          message: 'A test operation did not match its target',
        },
      })),
    }));

    const alert = within(screen.getByRole('dialog')).getByRole('alert');
    expect(alert).toHaveTextContent(display('replacemententry.patchInvalid'));
    expect(alert).toHaveTextContent('A test operation did not match its target');
    expect(within(screen.getByRole('dialog')).queryByText(display('replacemententry.patchedEntry')))
      .not.toBeInTheDocument();
  });

  it('keeps the loading dialog usable and lets a failed read be retried', () => {
    const onRetry = vi.fn();
    const { rerender } = render(modal({ onRetry }));

    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('status'));
    expect(screen.queryByRole('button', { name: t('reviewsubmissionmodal.reload') })).not.toBeInTheDocument();
    expect(onRetry).not.toHaveBeenCalled();

    rerender(modal({ onRetry, failed: true }));

    expect(screen.getByRole('dialog')).toContainElement(screen.getByRole('alert'));
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: t('reviewsubmissionmodal.reload') }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
