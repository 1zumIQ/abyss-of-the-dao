/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { codePointLimit } from './code-point-limit';

function Editor() {
  const [value, setValue] = useState('甲乙丙');
  return <textarea {...codePointLimit(3)} value={value} onChange={event => setValue(event.currentTarget.value)} />;
}

it('fits a pasted replacement between existing characters and leaves the caret after it', () => {
  render(<Editor />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  field.setSelectionRange(1, 2);
  field.setRangeText('𠮷多', 1, 2, 'end');
  fireEvent.input(field, { inputType: 'insertFromPaste' });
  expect(field.value).toBe('甲𠮷丙');
  expect(field.selectionStart).toBe(3);
});

it('allows intermediate composition text and limits the committed value', () => {
  render(<Editor />);
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  fireEvent.compositionStart(field);
  fireEvent.input(field, { target: { value: '甲乙拼音' }, isComposing: true });
  expect(field.value).toBe('甲乙拼音');
  fireEvent.compositionEnd(field);
  expect(field.value).toBe('甲乙拼');
});

it('keeps an uncontrolled search at the limit across repeated insertions', () => {
  render(<input type="search" defaultValue="𠮷" {...codePointLimit(1)} />);
  const field = screen.getByRole<HTMLInputElement>('searchbox');
  for (let i = 0; i < 2; i++) {
    field.setRangeText('x', 2, 2, 'end');
    fireEvent.input(field);
    expect(field.value).toBe('𠮷');
  }
});
