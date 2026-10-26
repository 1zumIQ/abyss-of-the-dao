/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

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

describe('KeywordChips', () => {
  it('confirms a trimmed keyword with Enter', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '  雪山  ' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(screen.getByText('雪山')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('waits for IME composition to end before confirming with Enter', () => {
    const onValues = vi.fn();
    render(<Harness onValues={onValues} />);
    const input = screen.getByRole('textbox');

    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: 'xueshan' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });

    expect(onValues).not.toHaveBeenCalled();
    expect(input).toHaveValue('xueshan');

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

    expect(screen.getByText('风')).toBeInTheDocument();
    expect(screen.getByText('雪')).toBeInTheDocument();
    expect(input).toHaveValue('山');
  });

  it('dedupes against existing chips and ignores blank input', () => {
    const onValues = vi.fn();
    render(<Harness initial={['雪']} onValues={onValues} />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '雪' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onValues).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onValues).not.toHaveBeenCalled();
  });

  it('removes a chip from its delete button', () => {
    render(<Harness initial={['风', '雪']} />);

    fireEvent.click(screen.getByRole('button', { name: "Delete Keyword 风" }));

    expect(screen.queryByText('风')).not.toBeInTheDocument();
    expect(screen.getByText('雪')).toBeInTheDocument();
  });

  it('removes the last chip with Backspace on an empty input', () => {
    render(<Harness initial={['风', '雪']} />);
    const input = screen.getByRole('textbox');

    fireEvent.keyDown(input, { key: 'Backspace' });

    expect(screen.queryByText('雪')).not.toBeInTheDocument();
    expect(screen.getByText('风')).toBeInTheDocument();
  });

  it('commits pending text on blur', () => {
    render(<Harness />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '冰' } });
    fireEvent.blur(input);

    expect(screen.getByText('冰')).toBeInTheDocument();
  });
});
