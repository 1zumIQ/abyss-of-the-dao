/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
  RegexFields,
  ScriptFields,
  WorldbookFields,
  type WorldbookFieldsHandle,
  type WorldbookFieldsProps,
} from './EntryFields';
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
  if (entry?.type !== 'worldbook') throw new TypeError('Expected a Worldbook fixture');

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
    const toggle = screen.getByRole('switch', { name: 'Enable entry' });
    const initial = toggle.getAttribute('aria-checked') === 'true';
    toggle.focus();
    await userEvent.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-checked', String(!initial));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: !initial }));
  });

  it('maps the regex enabled switch to the inverse disabled value', () => {
    // The native body the readonly source view projects; Regex entries change it by replacement.
    const entry = {
      type: 'regex' as const,
      content: {
        id: '550e8400-e29b-41d4-a716-446655440000', scriptName: 'Regex', disabled: false, runOnEdit: false,
        findRegex: '', trimStrings: [], replaceString: '', placement: [], substituteRegex: 0,
        minDepth: null, maxDepth: null, markdownOnly: false, promptOnly: false,
      },
    };
    const onChange = vi.fn();
    const { rerender } = render(<RegexFields content={entry.content} disabled={false} idPrefix={idPrefix} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Enable entry' });
    expect(toggle).toHaveAttribute('aria-checked', String(!entry.content.disabled));
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ disabled: !entry.content.disabled }));
    const updated = { ...entry.content, disabled: !entry.content.disabled };
    rerender(<RegexFields content={updated} disabled={false} idPrefix={idPrefix} onChange={onChange} />);
    expect(toggle).toHaveAttribute('aria-checked', String(!updated.disabled));
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ disabled: entry.content.disabled }));
    rerender(<RegexFields content={entry.content} disabled idPrefix={idPrefix} onChange={onChange} />);
    expect(toggle).toBeDisabled();
  });

  it('updates the script default and respects read-only mode', () => {
    const entry = {
      type: 'script' as const,
      content: {
        name: 'Script', enabled: false, content: '', info: '', button: { enabled: true, buttons: [] }, data: {},
        export_with: { data: true, button: true },
      },
    };
    const onChange = vi.fn();
    const { rerender } = render(<ScriptFields content={entry.content} disabled={false} idPrefix={idPrefix} onChange={onChange} />);
    const toggle = screen.getByRole('switch', { name: 'Enable by default' });
    expect(toggle).toHaveAttribute('aria-checked', String(entry.content.enabled));
    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ enabled: !entry.content.enabled }));
    rerender(<ScriptFields content={entry.content} disabled idPrefix={idPrefix} onChange={onChange} />);
    expect(toggle).toBeDisabled();
  });
});

describe('WorldbookFields advanced group summaries', () => {
  it('keeps the advanced area and each settings group collapsed until requested', () => {
    render(<WorldbookHarness />);

    const activation = screen.getByRole('checkbox', { name: "Do not scan this entry's content", hidden: true });
    expect(activation).not.toBeVisible();
    fireEvent.click(screen.getByText("Advanced settings"));
    fireEvent.click(screen.getByText("Activation and recursion"));
    expect(activation).toBeVisible();
  });
});

describe('WorldbookFields content editing', () => {
  it('switches injection content between one source view and one preview view', async () => {
    render(<WorldbookHarness />);

    expect(screen.getByRole('button', { name: "Source" })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText("Injected content")).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Preview" }));

    await screen.findByText(/Line one/u);
    expect(screen.getByLabelText("Injected content Markdown preview"))
      .toHaveTextContent(/Line one\s+Line two/u);
    expect(screen.queryByLabelText("Injected content")).not.toBeInTheDocument();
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
    fireEvent.click(screen.getByRole('button', { name: "Preview" }));
    await screen.findByLabelText("Injected content Markdown preview");

    act(() => ref.current?.focusContent({ line: 2, column: 3 }));

    const source = await screen.findByLabelText("Injected content");
    await waitFor(() => expect(source).toHaveFocus());
    expect(screen.getByRole('button', { name: "Source" })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WorldbookFields insertion position', () => {
  it('selects and retains a non-default insertion position', async () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const position = screen.getByRole('combobox', { name: "Insertion position" });
    expect(position).toHaveTextContent("After character definition");

    fireEvent.pointerDown(position, {
      button: 0,
      ctrlKey: false,
      pointerType: 'mouse',
    });
    fireEvent.click(await screen.findByRole('option', { name: "At specified depth" }));

    expect(current.extensions.position).toBe(4);
    expect(current.position).toBe('after_char');
    expect(position).toHaveTextContent("At specified depth");
  });
});

describe('WorldbookFields Tavern activation semantics', () => {
  it('keeps constant and vector activation mutually exclusive', () => {
    const initial = worldbookContent();
    initial.extensions.vectorized = true;
    let current = initial;
    render(
      <WorldbookHarness
        initial={initial}
        onValue={(value) => { current = value; }}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: "Always active" }));
    expect(current.constant).toBe(true);
    expect(current.extensions.vectorized).toBe(false);

    fireEvent.click(screen.getByRole('checkbox', { name: "Enable semantic matching" }));
    expect(current.constant).toBe(false);
    expect(current.extensions.vectorized).toBe(true);
  });
});

describe('WorldbookFields Draft numeric input', () => {
  it('writes a non-nullable empty string directly into the Draft value', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);

    const input = screen.getByRole('textbox', { name: "Insertion order" });
    fireEvent.change(input, { target: { value: '' } });

    expect(current.insertion_order).toBe('');
    expect(input).toHaveValue('');
  });

  it('keeps nullable partial text but restores null when the control is cleared', () => {
    let current = worldbookContent();
    const initial = worldbookContent();
    initial.extensions = { ...initial.extensions, scan_depth: 12 };
    render(<WorldbookHarness initial={initial} onValue={(value) => { current = value; }} />);

    const input = screen.getByRole('textbox', { name: "Recent messages to scan" });
    fireEvent.change(input, { target: { value: '1e' } });
    expect(current.extensions.scan_depth).toBe('1e');

    fireEvent.change(input, { target: { value: '' } });

    expect(current.extensions.scan_depth).toBeNull();
    expect(input).toHaveValue('');
  });

  it('preserves partial and invalid strings while deriving feedback after touch', () => {
    let current = worldbookContent();
    render(<WorldbookHarness onValue={(value) => { current = value; }} />);
    const input = screen.getByRole('textbox', { name: "Insertion order" });

    fireEvent.change(input, { target: { value: '1e' } });
    expect(current.insertion_order).toBe('1e');
    expect(input).not.toHaveAttribute('aria-invalid', 'true');

    fireEvent.blur(input);
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription();
    fireEvent.click(screen.getByRole('button', { name: "View Insertion order error" }));
    expect(screen.getByRole('dialog', { name: "Insertion order error" })).toBeVisible();

    fireEvent.change(input, { target: { value: '12' } });
    expect(current.insertion_order).toBe('12');
    expect(input).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('validates canonical integers and configured bounds without mutating their text', () => {
    expect(draftNumberInputError('', { min: 0 })).not.toBeNull();
    expect(draftNumberInputError('-', { min: -1 })).not.toBeNull();
    expect(draftNumberInputError('01', { min: 0 })).not.toBeNull();
    expect(draftNumberInputError('-1', { min: -1, max: 9_999 })).toBeNull();
    expect(draftNumberInputError(10_000, { max: 9_999 }))
      .not.toBeNull();
    expect(draftNumberInputError('10000', { max: 9_999 }))
      .not.toBeNull();
  });

});
