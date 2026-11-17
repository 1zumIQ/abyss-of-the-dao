/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { messages } from '@daoyuan/editor/ui/messages';
import { KeywordChips } from './KeywordChips';

function Harness({ initial = [] as readonly string[], onValues }: {
  initial?: readonly string[];
  onValues?: (values: readonly string[]) => void;
}) {
  const [values, setValues] = useState<readonly string[]>(initial);
  return (
    <KeywordChips
      disabled={false}
      id="keywords"
      values={values}
      onChange={(next) => {
        setValues(next);
        onValues?.(next);
      }}
    />
  );
}

/** The confirmed keywords, in display order. */
const chips = () => screen.queryAllByRole('listitem').map((chip) => chip.textContent);
const deleteChip = (value: string) => screen.getByRole('button', {
  name: translate(messages, 'en', 'stringchips.delete', {
    value1: translate(messages, 'en', 'keywordchips.keyword'),
    value2: value,
  }),
});

describe('KeywordChips', () => {
  it('confirms a trimmed keyword with Enter', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '  雪山  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(chips()).toEqual(['雪山']);
    expect(input).toHaveValue('');
  });

  it('does not confirm with Enter while IME composition is active', () => {
    const onValues = vi.fn();
    render(<Harness onValues={onValues} />);
    const input = screen.getByRole('textbox');

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'xueshan' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });

    expect(onValues).not.toHaveBeenCalled();
    expect(input).toHaveValue('xueshan');
  });

  it('confirms the composed text with Enter after composition ends', () => {
    const onValues = vi.fn();
    render(<Harness onValues={onValues} />);
    const input = screen.getByRole('textbox');
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'xueshan' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });

    fireEvent.change(input, { target: { value: '雪山' } });
    fireEvent.compositionEnd(input);
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onValues).toHaveBeenCalledExactlyOnceWith(['雪山']);
    expect(input).toHaveValue('');
  });

  it('confirms tokens with half-width and full-width commas', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '风,雪，山' } });

    expect(chips()).toEqual(['风', '雪']);
    expect(input).toHaveValue('山');
  });

  it.each([
    ['a keyword that is already a chip', '雪'],
    ['blank input', '   '],
  ])('ignores %s', (_label, text) => {
    const onValues = vi.fn();
    render(<Harness initial={['雪']} onValues={onValues} />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(onValues).not.toHaveBeenCalled();
    expect(chips()).toEqual(['雪']);
  });

  it('removes a chip from its delete button', () => {
    render(<Harness initial={['风', '雪']} />);

    fireEvent.click(deleteChip('风'));

    expect(chips()).toEqual(['雪']);
  });

  it('removes the last chip with Backspace on an empty input', () => {
    render(<Harness initial={['风', '雪']} />);

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Backspace' });

    expect(chips()).toEqual(['风']);
  });

  it('commits pending text on blur', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '冰' } });
    fireEvent.blur(input);

    expect(chips()).toEqual(['冰']);
  });
});
