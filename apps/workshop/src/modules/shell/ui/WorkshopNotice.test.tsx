/** @vitest-environment jsdom */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { WorkshopNotice, WorkshopNoticeRegion } from './WorkshopNotice';

function Notices() {
  const [open, setOpen] = useState(true);
  return <WorkshopNoticeRegion>
    <main>
      <h1>Preview content</h1>
      {open ? <WorkshopNotice floating role="alert" label="Directory error" onDismiss={() => setOpen(false)}>
        Directory is unavailable
      </WorkshopNotice> : null}
      <WorkshopNotice floating role="status" label="Apply progress">Writing</WorkshopNotice>
      <WorkshopNotice>Page description</WorkshopNotice>
    </main>
  </WorkshopNoticeRegion>;
}

describe('shared Workshop notice region', () => {
  it('keeps concurrent notices outside page content and dismisses only their owner', () => {
    render(<Notices />);
    const notices = within(screen.getByRole('region', { name: "Page notifications" }));
    const content = within(screen.getByRole('main'));
    expect(notices.getByRole('alert', { name: 'Directory error' })).toHaveTextContent('Directory is unavailable');
    expect(notices.getByRole('status', { name: 'Apply progress' })).toHaveTextContent('Writing');
    expect(content.queryByRole('alert')).not.toBeInTheDocument();
    expect(content.queryByRole('status')).not.toBeInTheDocument();
    expect(content.getByText('Page description')).toBeVisible();
    fireEvent.click(notices.getByRole('button', { name: "Dismiss notice" }));
    expect(notices.queryByRole('alert')).not.toBeInTheDocument();
    expect(notices.getByRole('status')).toHaveTextContent('Writing');
  });
});
