/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';
import {
  WorkshopSideDrawerContent,
  WorkshopSideDrawerDescription,
  WorkshopSideDrawerTitle,
} from './WorkshopSideDrawer';
import { translate } from '@daoyuan/i18n/core';
import { Dialog } from '@daoyuan/ui/dialog';
import { uiMessages } from '@daoyuan/ui/messages';
import { SideDrawer } from '@daoyuan/ui/side-drawer';

describe('WorkshopOverlay', () => {
  it('applies shared chrome to a centered modal', () => {
    render(
      <Dialog open>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>Confirm action</WorkshopModalTitle>
            <WorkshopModalDescription>Check the action before continuing.</WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>Content</WorkshopOverlayBody>
        </WorkshopModalContent>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('Confirm action');
    expect(dialog).toHaveAccessibleDescription('Check the action before continuing.');
    expect(screen.getByRole('button', { name: translate(uiMessages, 'en', 'close') })).toBeInTheDocument();
  });

  it('renders every right-side panel on the Base UI side drawer with the shared chrome', () => {
    render(
      <SideDrawer open swipeDirection="right">
        <WorkshopSideDrawerContent closeLabel="Close review workspace" size="wide">
          <WorkshopOverlayHeader>
            <WorkshopSideDrawerTitle>Review workspace</WorkshopSideDrawerTitle>
            <WorkshopSideDrawerDescription>Decision and dependency checks</WorkshopSideDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>Checks</WorkshopOverlayBody>
        </WorkshopSideDrawerContent>
      </SideDrawer>,
    );

    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveAccessibleName('Review workspace');
    expect(drawer).toHaveAccessibleDescription('Decision and dependency checks');
    expect(screen.getByRole('button', { name: 'Close review workspace' }))
      .toBeInTheDocument();
  });
});
