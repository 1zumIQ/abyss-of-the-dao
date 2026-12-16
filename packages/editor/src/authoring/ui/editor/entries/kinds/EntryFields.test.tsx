/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';

import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';

import {
  draftNumberInputError,
  WorldbookFields,
  type WorldbookFieldsHandle,
  type WorldbookFieldsProps,
} from './EntryFields';

// Module boundaries let a kinds/ test import only its own area, so the entries catalog
// (../messages) is out of reach here; these literals mirror its English copy.
const copy = {
  'worldbookfields.activationAndRecursion': 'Activation and recursion',
  'worldbookfields.advancedSettings': 'Advanced',
  'worldbookfields.afterCharacterDefinition': 'After character definition',
  'worldbookfields.alwaysActive': 'Always active',
  'worldbookfields.atSpecifiedDepth': 'At specified depth',
  'worldbookfields.doNotScanThisEntrySContent': 'Exclude from recursion',
  'worldbookfields.enableEntry': 'Enabled',
  'worldbookfields.enableSemanticMatching': 'Semantic matching',
  'worldbookfields.injectedContent': 'Content',
  'worldbookfields.injectedContentMarkdownPreview': 'Content preview',
  'worldbookfields.injectedContentView': 'Content view',
  'worldbookfields.insertionOrder': 'Order',
  'worldbookfields.insertionPosition': 'Position',
  'worldbookfields.recentMessagesToScan': 'Scan depth',
} as const;
const t = (key: keyof typeof copy) => copy[key];
const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);
// @daoyuan/ui keeps the Markdown view tab labels private to MarkdownViewTabs.
const markdownSourceView = 'Source';
const markdownPreviewView = 'Preview';
const contentViews = () => screen.getByRole('group', { name: t('worldbookfields.injectedContentView') });

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ab1';
const idPrefix = 'entry-fields-test';

function worldbookContent(): WorldbookFieldsProps['content'] {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Snow lore' },
    {
      entryId: () => entryId,
      regexId: () => '550e8400-e29b-41d4-a716-446655440000',
    },
  );
  const entry = created.draft.entries[created.entryId];
  if (entry?.type !== 'worldbook' || entry.operation !== 'add') throw new TypeError('Expected a Worldbook addition fixture');

  return {
    ...entry.content.worldbook,
    content: 'Line one\nLine two',
    extensions: {
      ...entry.content.worldbook.extensions,
      delay_until_recursion: 3,
    },
  };
}

function WorldbookHarness({
  initial = worldbookContent(),
  onValue,
}: Readonly<{
  initial?: WorldbookFieldsProps['content'];
  onValue?: (content: WorldbookFieldsProps['content']) => void;
}>) {
  const [content, setContent] = useState(initial);
  return (
    <WorldbookFields
      content={content}
      disabled={false}
      idPrefix={idPrefix}
      onChange={(next) => {
        setContent(next);
        onValue?.(next);
      }}
    />
  );
}

describe('entry enabled switches', () => {
  it('toggles the worldbook enabled value with the keyboard', async () => {
    const onValue = vi.fn();
    render(<WorldbookHarness onValue={onValue} />);
    const toggle = screen.getByRole('switch', { name: t('worldbookfields.enableEntry') });
    const initial = toggle.getAttribute('aria-checked') === 'true';
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-checked', String(!initial));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: !initial }));
  });
});

describe('WorldbookFields advanced group summaries', () => {
  it('keeps the advanced area and each settings group collapsed until requested', () => {
    render(<WorldbookHarness />);

    const activation = screen.getByRole('checkbox', { name: t('worldbookfields.doNotScanThisEntrySContent'), hidden: true });
    expect(activation).not.toBeVisible();
    fireEvent.click(screen.getByText(t('worldbookfields.advancedSettings')));
    fireEvent.click(screen.getByText(t('worldbookfields.activationAndRecursion')));
    expect(activation).toBeVisible();
  });
});

describe('WorldbookFields content editing', () => {
  it('starts on the source view', () => {
    render(<WorldbookHarness />);

    expect(within(contentViews()).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(t('worldbookfields.injectedContent'))).toBeInTheDocument();
  });

  it('replaces the source with the rendered preview', async () => {
    render(<WorldbookHarness />);

    fireEvent.click(within(contentViews()).getByRole('button', { name: markdownPreviewView }));

    await screen.findByText(/Line one/u);
    expect(screen.getByLabelText(t('worldbookfields.injectedContentMarkdownPreview')))
      .toHaveTextContent(/Line one\s+Line two/u);
    expect(screen.queryByLabelText(t('worldbookfields.injectedContent'))).not.toBeInTheDocument();
  });

  it('returns from preview and focuses source through the owning field handle', async () => {
    const ref = createRef<WorldbookFieldsHandle>();
    render(
      <WorldbookFields
        ref={ref}
        content={worldbookContent()}
        disabled={false}
        idPrefix={idPrefix}
        onChange={() => undefined}
      />,
    );
    fireEvent.click(within(contentViews()).getByRole('button', { name: markdownPreviewView }));
    await screen.findByLabelText(t('worldbookfields.injectedContentMarkdownPreview'));

    act(() => ref.current?.focusContent({ line: 2, column: 3 }));

    const source = await screen.findByLabelText(t('worldbookfields.injectedContent'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(contentViews()).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WorldbookFields insertion position', () => {
  it('selects and retains a non-default insertion position', async () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const position = screen.getByRole('combobox', { name: t('worldbookfields.insertionPosition') });
    expect(position).toHaveTextContent(t('worldbookfields.afterCharacterDefinition'));

    fireEvent.pointerDown(position, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(await screen.findByRole('option', { name: t('worldbookfields.atSpecifiedDepth') }));

    expect(current.extensions.position).toBe(4);
    expect(current.position).toBe('after_char');
    expect(position).toHaveTextContent(t('worldbookfields.atSpecifiedDepth'));
  });
});

describe('WorldbookFields Tavern activation semantics', () => {
  it('turns semantic matching off when always-active is turned on', () => {
    const initial = worldbookContent();
    initial.extensions.vectorized = true;
    let current = initial;
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    fireEvent.click(screen.getByRole('checkbox', { name: t('worldbookfields.alwaysActive') }));

    expect(current.constant).toBe(true);
    expect(current.extensions.vectorized).toBe(false);
  });

  it('turns always-active off when semantic matching is turned on', () => {
    const initial = worldbookContent();
    initial.constant = true;
    initial.extensions.vectorized = false;
    let current = initial;
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    fireEvent.click(screen.getByRole('checkbox', { name: t('worldbookfields.enableSemanticMatching') }));

    expect(current.constant).toBe(false);
    expect(current.extensions.vectorized).toBe(true);
  });
});

describe('WorldbookFields Draft numeric input', () => {
  const order = () => screen.getByRole('textbox', { name: t('worldbookfields.insertionOrder') });
  const scanDepth = () => screen.getByRole('textbox', { name: t('worldbookfields.recentMessagesToScan') });

  it('writes a non-nullable empty string directly into the Draft value', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    fireEvent.change(order(), { target: { value: '' } });

    expect(current.insertion_order).toBe('');
  });

  function renderWithScanDepth(onValue: (value: WorldbookFieldsProps['content']) => void) {
    const initial = worldbookContent();
    initial.extensions = { ...initial.extensions, scan_depth: 12 };
    render(<WorldbookHarness initial={initial} onValue={onValue} />);
  }

  it('keeps nullable partial text in the Draft value', () => {
    let current = worldbookContent();
    renderWithScanDepth((value) => { current = value; });

    fireEvent.change(scanDepth(), { target: { value: '1e' } });

    expect(current.extensions.scan_depth).toBe('1e');
  });

  it('restores null when a nullable control is cleared', () => {
    let current = worldbookContent();
    renderWithScanDepth((value) => { current = value; });
    fireEvent.change(scanDepth(), { target: { value: '1e' } });

    fireEvent.change(scanDepth(), { target: { value: '' } });

    expect(current.extensions.scan_depth).toBeNull();
    expect(scanDepth()).toHaveValue('');
  });

  it('keeps a partial number as text without flagging it before the field is left', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    fireEvent.change(order(), { target: { value: '1e' } });

    expect(current.insertion_order).toBe('1e');
    expect(order()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('flags an invalid number with viewable feedback after blur', () => {
    render(<WorldbookHarness />);
    const orderFeedback = { label: t('worldbookfields.insertionOrder'), tone: tUi('error') };
    fireEvent.change(order(), { target: { value: '1e' } });

    fireEvent.blur(order());

    expect(order()).toHaveAttribute('aria-invalid', 'true');
    expect(order()).toHaveAccessibleDescription();
    fireEvent.click(screen.getByRole('button', { name: tUi('viewFeedback', orderFeedback) }));
    expect(screen.getByRole('dialog', { name: tUi('feedbackDetails', orderFeedback) })).toBeVisible();
  });

  it('clears the feedback once the number is valid', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);
    fireEvent.change(order(), { target: { value: '1e' } });
    fireEvent.blur(order());

    fireEvent.change(order(), { target: { value: '12' } });

    expect(current.insertion_order).toBe('12');
    expect(order()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it.each([
    ['an empty string', '', { min: 0 }],
    ['a lone minus sign', '-', { min: -1 }],
    ['a leading zero', '01', { min: 0 }],
    ['a number above the maximum', 10_000, { max: 9_999 }],
    ['text above the maximum', '10000', { max: 9_999 }],
  ] as const)('rejects %s', (_case, value, bounds) => {
    expect(draftNumberInputError(value, bounds)).not.toBeNull();
  });

  it('accepts a canonical integer within its bounds', () => {
    expect(draftNumberInputError('-1', { min: -1, max: 9_999 })).toBeNull();
  });
});
