/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { translate } from '@daoyuan/i18n/core';

import { Notice } from './notice';
import { uiMessages } from './ui-messages';

function InlineNotices() {
  const [open, setOpen] = useState(true);
  return <main>
    <h1>Preview content</h1>
    {open ? <Notice role="alert" label="Directory error" title="Directory unavailable" onDismiss={() => setOpen(false)}>
      Try again later
    </Notice> : null}
    <Notice>Page description</Notice>
  </main>;
}

describe('inline Workshop notice', () => {
  it('renders title and description in page flow and dismisses through its owner', () => {
    render(<InlineNotices />);
    const content = screen.getByRole('main');
    expect(content).toContainElement(screen.getByRole('alert', { name: 'Directory error' }));
    expect(screen.getByRole('alert', { name: 'Directory error' }))
      .toHaveTextContent('Directory unavailable');
    expect(screen.getByRole('alert', { name: 'Directory error' }))
      .toHaveTextContent('Try again later');
    expect(screen.getByText('Page description')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: translate(uiMessages, 'en', 'dismissNotice') }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Page description')).toBeVisible();
  });
});
