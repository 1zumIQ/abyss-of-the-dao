import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PortraitVariantToggle } from './index';

describe('PortraitVariantToggle', () => {
  it('toggles to the opposite portrait variant from the whole switch control', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="male" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'false');
    expect(switchControl).toHaveTextContent('♂');
    expect(switchControl).toHaveTextContent('♀');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('female');
  });

  it('switches back to the male portrait when the female portrait is active', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(<PortraitVariantToggle activeVariant="female" onChange={onChange} />);

    const switchControl = screen.getByRole('switch', { name: '使用女版立绘' });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    await user.click(switchControl);

    expect(onChange).toHaveBeenCalledWith('male');
  });
});
