/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { worldbookPositionLabels } from '@daoyuan/release-presentation/domain/worldbook-positions';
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

// Tooltips measure their trigger; jsdom has no ResizeObserver.
vi.stubGlobal('ResizeObserver', class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
});

// Module boundaries let a kinds/ test import only its own area, so the entries catalog
// (../messages) is out of reach here; these literals mirror its English copy.
const copy = {
  'fields.advanced': 'Advanced',
  'fields.activation': 'Activation',
  'fields.activationAlways': 'Always',
  'fields.chance': 'Chance',
  'fields.content': 'Content',
  'fields.contentPreview': 'Content preview',
  'fields.contentView': 'Content view',
  'fields.enabled': 'Enabled',
  'fields.excludeRecursion': 'Not triggered by other entries',
  'fields.order': 'Order',
  'fields.position': 'Position',
  'fields.probability': 'Probability',
  'fields.probabilityAlways': 'Always inserted when it activates.',
  'fields.probabilityOff': 'Off: always inserted when it activates.',
  'fields.recursionLevel': 'Recursion level',
  'fields.resetAdvanced': 'Reset advanced to defaults',
  'fields.scanDepth': 'Scan depth',
  'fields.useProbability': 'Use probability',
  'fields.vectorized': 'Vectorized',
} as const;
const t = (key: keyof typeof copy) => copy[key];
// @daoyuan/ui keeps the Markdown view tab labels private to MarkdownViewTabs.
const markdownSourceView = 'Source';
const markdownPreviewView = 'Preview';
const contentViews = () => screen.getByRole('group', { name: t('fields.contentView') });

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
    const toggle = screen.getByRole('switch', { name: t('fields.enabled') });
    const initial = toggle.getAttribute('aria-checked') === 'true';
    act(() => toggle.focus());
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-checked', String(!initial));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: !initial }));
  });
});

describe('WorldbookFields advanced panel', () => {
  it('keeps the advanced settings collapsed until requested', () => {
    render(<WorldbookHarness />);

    const exclude = screen.getByRole('checkbox', { name: t('fields.excludeRecursion'), hidden: true });
    expect(exclude).not.toBeVisible();
    fireEvent.click(screen.getByText(t('fields.advanced')));
    expect(exclude).toBeVisible();
  });

  it('summarizes changed settings and resets them to the defaults', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    // The fixture delays recursion until level 3.
    expect(screen.getByText('Delayed until recursion · Recursion level 3')).toBeInTheDocument();
    expect(screen.getByText('2 changed')).toBeInTheDocument();
    fireEvent.click(screen.getByText(t('fields.advanced')));
    fireEvent.click(screen.getByRole('button', { name: t('fields.resetAdvanced') }));

    expect(current.extensions.delay_until_recursion).toBe(false);
    expect(screen.getByText('All defaults')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('fields.resetAdvanced') })).not.toBeInTheDocument();
  });

  it('puts the probability switch and chance in one row, described by the hint', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);
    fireEvent.click(screen.getByText(t('fields.advanced')));

    const probability = screen.getByRole('region', { name: t('fields.probability') });
    const chance = within(probability).getByRole('textbox', { name: t('fields.chance') });
    const use = within(probability).getByRole('checkbox', { name: t('fields.useProbability') });
    expect(chance.closest('.c-set')).toBe(use.closest('.c-set'));
    expect(within(probability).getByText(t('fields.probabilityAlways'))).toHaveClass('c-set__desc');

    fireEvent.click(use);
    expect(current.extensions.useProbability).toBe(false);
    expect(chance).toBeDisabled();
    expect(within(probability).getByText(t('fields.probabilityOff'))).toBeInTheDocument();
  });
});

describe('WorldbookFields content editing', () => {
  it('starts on the source view', () => {
    render(<WorldbookHarness />);

    expect(within(contentViews()).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(t('fields.content'))).toBeInTheDocument();
  });

  it('replaces the source with the rendered preview', async () => {
    render(<WorldbookHarness />);

    fireEvent.click(within(contentViews()).getByRole('button', { name: markdownPreviewView }));

    await screen.findByText(/Line one/u);
    expect(screen.getByLabelText(t('fields.contentPreview')))
      .toHaveTextContent(/Line one\s+Line two/u);
    expect(screen.queryByLabelText(t('fields.content'))).not.toBeInTheDocument();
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
    await screen.findByLabelText(t('fields.contentPreview'));

    act(() => ref.current?.focusContent({ line: 2, column: 3 }));

    const source = await screen.findByLabelText(t('fields.content'));
    await waitFor(() => expect(source).toHaveFocus());
    expect(within(contentViews()).getByRole('button', { name: markdownSourceView })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WorldbookFields insertion position', () => {
  it('selects and retains a non-default insertion position', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const position = screen.getByRole('combobox', { name: t('fields.position') });
    expect(position).toHaveDisplayValue(worldbookPositionLabels('en')[1]!);

    fireEvent.change(position, { target: { value: '4' } });

    expect(current.extensions.position).toBe(4);
    expect(current.position).toBe('after_char');
    expect(position).toHaveDisplayValue(worldbookPositionLabels('en')[4]!);
  });
});

describe('WorldbookFields Tavern activation semantics', () => {
  it('turns semantic matching off when always-active is turned on', () => {
    const initial = worldbookContent();
    initial.extensions.vectorized = true;
    let current = initial;
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    fireEvent.click(within(screen.getByRole('group', { name: t('fields.activation') })).getByRole('button', { name: t('fields.activationAlways') }));

    expect(current.constant).toBe(true);
    expect(current.extensions.vectorized).toBe(false);
  });

  it('turns always-active off when semantic matching is turned on', () => {
    const initial = worldbookContent();
    initial.constant = true;
    initial.extensions.vectorized = false;
    let current = initial;
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    fireEvent.click(screen.getByRole('checkbox', { name: t('fields.vectorized'), hidden: true }));

    expect(current.constant).toBe(false);
    expect(current.extensions.vectorized).toBe(true);
  });
});

describe('WorldbookFields Draft numeric input', () => {
  const order = () => screen.getByRole('textbox', { name: t('fields.order') });
  const scanDepth = () => screen.getByRole('textbox', { name: t('fields.scanDepth'), hidden: true });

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

  it('flags an invalid number in the label row after blur', () => {
    render(<WorldbookHarness />);
    fireEvent.change(order(), { target: { value: '1e' } });

    fireEvent.blur(order());

    expect(order()).toHaveAttribute('aria-invalid', 'true');
    expect(order()).toHaveAccessibleDescription('Use a whole number');
    expect(screen.getByRole('alert')).toHaveTextContent('Use a whole number');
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

describe('WorldbookFields recursion level', () => {
  const level = () => screen.getByRole('textbox', { name: t('fields.recursionLevel'), hidden: true });

  function renderLevel() {
    const saved: unknown[] = [];
    render(<WorldbookHarness onValue={(value) => { saved.push(value.extensions.delay_until_recursion); }} />);
    fireEvent.click(screen.getByText(t('fields.advanced')));
    return saved;
  }

  it('accepts a level whose first digit means any level or no delay', async () => {
    const user = userEvent.setup();
    const saved = renderLevel();
    await user.clear(level());
    await user.type(level(), '10');

    expect(level()).toHaveValue('10');
    expect(saved).not.toContain(false);
    expect(saved.at(-1)).toBe('10');
  });

  it('reads 1 as any level, like an empty field', async () => {
    const user = userEvent.setup();
    const saved = renderLevel();
    await user.clear(level());
    await user.type(level(), '1');
    await user.tab();

    expect(saved.at(-1)).toBe(true);
    expect(level()).toHaveValue('');
    expect(level()).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('turns the delay off for 0 once the field is left', async () => {
    const user = userEvent.setup();
    const saved = renderLevel();
    await user.clear(level());
    await user.type(level(), '0');
    expect(saved).not.toContain(false);
    await user.tab();

    expect(saved.at(-1)).toBe(false);
    expect(level()).toBeDisabled();
  });

  it('flags a level no submission accepts', async () => {
    const user = userEvent.setup();
    const saved = renderLevel();
    await user.clear(level());
    await user.type(level(), '-3');
    await user.tab();

    expect(saved.at(-1)).toBe('-3');
    expect(level()).toHaveAttribute('aria-invalid', 'true');
  });
});
