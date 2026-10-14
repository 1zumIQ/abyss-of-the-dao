/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  WorkshopDrawer,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from './WorkshopOverlay';

describe('WorkshopOverlay', () => {
  it('applies shared chrome to a centered modal', () => {
    render(
      <WorkshopModal open>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>Confirm action</WorkshopModalTitle>
            <WorkshopModalDescription>Check the action before continuing.</WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>{"Content"}</WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('Confirm action');
    expect(dialog).toHaveAccessibleDescription('Check the action before continuing.');
    expect(screen.getByRole('button', { name: "Close" })).toBeInTheDocument();
  });

  it('keeps drawer geometry distinct while reusing the shared chrome', () => {
    render(
      <WorkshopDrawer open>
        <WorkshopDrawerContent closeLabel="Close issue list">
          <WorkshopOverlayHeader>
            <WorkshopDrawerTitle>{"Issue list"}</WorkshopDrawerTitle>
            <WorkshopDrawerDescription>{"Current content has issues"}</WorkshopDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>Issue</WorkshopOverlayBody>
        </WorkshopDrawerContent>
      </WorkshopDrawer>,
    );

    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveAccessibleName("Issue list");
    expect(drawer).toHaveAccessibleDescription("Current content has issues");
    expect(screen.getByRole('button', { name: "Close issue list" }))
      .toBeInTheDocument();
  });
});
