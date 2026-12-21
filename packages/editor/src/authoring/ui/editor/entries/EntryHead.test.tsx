/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';

import { EntryHead } from './EntryHead';
import { EntryTypeIcon } from './EntryOrderGroup';

describe('EntryHead', () => {
  it.each(['worldbook', 'character', 'regex', 'script'] as const)('shows the list row icon of a %s entry', (type) => {
    const head = render(
      <EntryHead
        entryId="entry_1"
        type={type}
        title="Entry"
        deleteDisabled={false}
        onDelete={() => undefined}
        menuRef={createRef()}
      />,
    );
    const row = render(<EntryTypeIcon type={type} />);
    const headIcon = head.container.querySelector('.c-head__icon svg');
    expect(headIcon?.getAttribute('class')).toBe(row.container.querySelector('svg')?.getAttribute('class'));
  });
});
