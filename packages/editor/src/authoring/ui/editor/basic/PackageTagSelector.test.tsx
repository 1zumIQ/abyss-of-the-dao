/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_PACKAGE_TAG_IDS, type WorkshopPackageTagId } from '@daoyuan/domain/dymod/package-tags';
import { translate } from '@daoyuan/i18n/core';
import { workshopPackageTagLabel } from '@daoyuan/release-presentation/domain/package-tags';

import { messages } from './messages';
import { PackageTagSelector } from './PackageTagSelector';

const tag = (id: WorkshopPackageTagId) => screen.getByRole('button', { name: workshopPackageTagLabel(id, 'en') });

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
  it('offers only the controlled catalog, without free-form entry', () => {
    render(<Harness />);

    const group = screen.getByRole('group', { name: translate(messages, 'en', 'basicinformationform.topicTags') });
    expect(new Set(within(group).getAllByRole('button'))).toEqual(new Set(WORKSHOP_PACKAGE_TAG_IDS.map(tag)));
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('emits selected tags in catalog order', () => {
    const onValue = vi.fn();
    render(<Harness onValue={onValue} />);

    fireEvent.click(tag('other'));
    fireEvent.click(tag('story'));

    expect(onValue).toHaveBeenLastCalledWith(['story', 'other']);
    expect(tag('story')).toHaveAttribute('aria-pressed', 'true');
    expect(tag('gameplay')).toHaveAttribute('aria-pressed', 'false');
  });

  it('disables only unselected tags at the five-tag limit', () => {
    render(<Harness initial={['story', 'character', 'gameplay', 'utility', 'visual']} />);

    expect(tag('other')).toBeDisabled();
    expect(tag('story')).toBeEnabled();

    fireEvent.click(tag('story'));
    expect(tag('other')).toBeEnabled();
  });

  it('disables every option in read-only mode', () => {
    render(<Harness disabled initial={['story']} />);

    for (const chip of screen.getAllByRole('button')) {
      expect(chip).toBeDisabled();
    }
  });
});
