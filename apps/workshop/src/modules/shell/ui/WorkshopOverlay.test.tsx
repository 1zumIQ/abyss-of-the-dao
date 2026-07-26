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
            <WorkshopModalTitle>确认操作</WorkshopModalTitle>
            <WorkshopModalDescription>请检查后继续。</WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>内容</WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveClass(
      'c-workshop-overlay__surface',
      'c-workshop-overlay__surface--modal',
    );
    expect(dialog).toHaveAccessibleName('确认操作');
    expect(dialog).toHaveAccessibleDescription('请检查后继续。');
    expect(screen.getByRole('button', { name: '关闭' })).toHaveClass(
      'c-workshop-overlay__close',
    );
    expect(document.querySelector('.c-workshop-overlay__backdrop')).toBeInTheDocument();
  });

  it('keeps drawer geometry distinct while reusing the shared chrome', () => {
    render(
      <WorkshopDrawer open>
        <WorkshopDrawerContent closeLabel="关闭问题清单">
          <WorkshopOverlayHeader>
            <WorkshopDrawerTitle>问题清单</WorkshopDrawerTitle>
            <WorkshopDrawerDescription>当前内容还有问题</WorkshopDrawerDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>问题</WorkshopOverlayBody>
        </WorkshopDrawerContent>
      </WorkshopDrawer>,
    );

    const drawer = screen.getByRole('dialog');
    expect(drawer).toHaveClass(
      'c-workshop-overlay__surface',
      'c-workshop-overlay__surface--drawer',
    );
    expect(drawer).toHaveAttribute('data-side', 'right');
    expect(screen.getByRole('button', { name: '关闭问题清单' })).toHaveClass(
      'c-workshop-overlay__close',
    );
    expect(document.querySelector('.c-workshop-overlay__backdrop')).toBeInTheDocument();
  });
});
