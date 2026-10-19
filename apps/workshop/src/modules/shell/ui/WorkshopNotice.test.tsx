/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { WorkshopNotice } from './WorkshopNotice';

function InlineNotices() {
  const [open, setOpen] = useState(true);
  return <main>
    <h1>Preview content</h1>
    {open ? <WorkshopNotice role="alert" label="Directory error" title="Directory unavailable" onDismiss={() => setOpen(false)}>
      Try again later
    </WorkshopNotice> : null}
    <WorkshopNotice>Page description</WorkshopNotice>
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
    fireEvent.click(screen.getByRole('button', { name: "Dismiss notice" }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('Page description')).toBeVisible();
  });
});
