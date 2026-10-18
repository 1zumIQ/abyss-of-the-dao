import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ModalBackdrop } from './ModalBackdrop';

function BackdropDismissHarness({ onBackgroundClick }: { onBackgroundClick: () => void }) {
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div onClick={onBackgroundClick}>
      <button type="button">Background card</button>
      {isOpen ? (
        <ModalBackdrop onDismiss={() => setIsOpen(false)}>
          <section data-testid="modal-content">Modal content</section>
        </ModalBackdrop>
      ) : null}
    </div>
  );
}

describe('ModalBackdrop', () => {
  it('dismisses only when the pointer press starts and ends on the backdrop', () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <ModalBackdrop onDismiss={onDismiss}>
        <section data-testid="modal-content">Modal content</section>
      </ModalBackdrop>,
    );
    const backdrop = container.querySelector<HTMLElement>('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();
    const content = screen.getByTestId('modal-content');

    fireEvent.pointerDown(backdrop!);
    fireEvent.pointerUp(content);
    fireEvent.click(content);
    fireEvent.pointerDown(content);
    fireEvent.pointerUp(backdrop!);
    fireEvent.click(backdrop!);

    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop!);
    fireEvent.pointerUp(backdrop!);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.click(backdrop!);

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('forgets a backdrop press after pointer cancellation', () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <ModalBackdrop onDismiss={onDismiss}>
        <section>Modal content</section>
      </ModalBackdrop>,
    );
    const backdrop = container.querySelector<HTMLElement>('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();

    fireEvent.pointerDown(backdrop!);
    fireEvent.pointerCancel(backdrop!);
    fireEvent.pointerUp(backdrop!);
    fireEvent.click(backdrop!);

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('keeps the overlay mounted through click and stops it reaching the background', () => {
    const onBackgroundClick = vi.fn();
    const { container } = render(
      <BackdropDismissHarness onBackgroundClick={onBackgroundClick} />,
    );
    const backdrop = container.querySelector<HTMLElement>('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();

    fireEvent.pointerDown(backdrop!);
    fireEvent.pointerUp(backdrop!);

    expect(container.querySelector('.l-modal-backdrop')).toBe(backdrop);
    expect(onBackgroundClick).not.toHaveBeenCalled();

    fireEvent.click(backdrop!);

    expect(container.querySelector('.l-modal-backdrop')).toBeNull();
    expect(onBackgroundClick).not.toHaveBeenCalled();
  });
});
