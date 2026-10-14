/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopPackageTagId } from '@/modules/content/domain';

import { PackageTagSelector } from './PackageTagSelector';

function Harness({
  initial = [] as readonly WorkshopPackageTagId[],
  onValue,
  disabled = false,
}: Readonly<{
  initial?: readonly WorkshopPackageTagId[];
  onValue?: (value: readonly WorkshopPackageTagId[]) => void;
  disabled?: boolean;
}>) {
  const [value, setValue] = useState<readonly WorkshopPackageTagId[]>(initial);
  return (
    <PackageTagSelector
      disabled={disabled}
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
    />
  );
}

describe('PackageTagSelector', () => {
  it('offers only the controlled catalog and emits catalog order', () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);

    expect(screen.getByRole('group', { name: "Topic tags" })).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')).toHaveLength(6);
    fireEvent.click(screen.getByRole('checkbox', { name: "Other" }));
    fireEvent.click(screen.getByRole('checkbox', { name: "Story" }));

    expect(onValue).toHaveBeenLastCalledWith(['story', 'other']);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('disables only unselected tags at the five-tag limit', () => {
    render(<Harness initial={['story', 'character', 'gameplay', 'utility', 'visual']} />);

    expect(screen.getByRole('checkbox', { name: "Other" })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: "Story" })).toBeEnabled();

    fireEvent.click(screen.getByRole('checkbox', { name: "Story" }));
    expect(screen.getByRole('checkbox', { name: "Other" })).toBeEnabled();
    expect(screen.getByText(/Selected\s*4 \/ 5/i)).toBeInTheDocument();
  });

  it('disables every option in read-only mode', () => {
    render(<Harness disabled initial={['story']} />);

    for (const checkbox of screen.getAllByRole('checkbox')) {
      expect(checkbox).toBeDisabled();
    }
  });
});
