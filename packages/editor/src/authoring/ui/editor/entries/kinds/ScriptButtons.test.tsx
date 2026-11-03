/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { ScriptButtons } from './ScriptButtons';

function Harness() {
  const [content, setContent] = useState({
    name: 'Test',
    enabled: true,
    content: '',
    info: '',
    button: { enabled: true, buttons: [{ name: 'First', visible: true }, { name: 'Second', visible: false }] },
    data: {},
    export_with: { data: true, button: true },
  });
  return <ScriptButtons content={content} disabled={false} idPrefix="buttons" onChange={setContent} />;
}

describe('ScriptButtons', () => {
  it('edits, toggles, removes and adds buttons without duplicate movement controls', () => {
    render(<Harness />);
    const first = screen.getByLabelText('Button 1 name');
    fireEvent.change(first, { target: { value: 'First edited' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show buttons' }));
    expect(screen.getByRole('checkbox', { name: 'Show buttons' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Button 1 visible' }));
    expect(screen.getByRole('checkbox', { name: 'Button 1 visible' })).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Remove button 1' }));
    expect(screen.getByLabelText('Button 1 name')).toHaveValue('Second');
    fireEvent.click(screen.getByRole('button', { name: 'Add button' }));
    expect(screen.getByLabelText('Button 2 name')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Drag to reorder button 1' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Move button/u })).not.toBeInTheDocument();
  });
});
