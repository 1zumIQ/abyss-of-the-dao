import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { ModalBackdrop } from "./ModalBackdrop";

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
    render(
      <ModalBackdrop onDismiss={onDismiss}>
        <section data-testid="modal-content">Modal content</section>
      </ModalBackdrop>,
    );
    const backdrop = screen.getByRole('presentation');
    const content = screen.getByTestId('modal-content');

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(content);
    fireEvent.click(content);
    fireEvent.pointerDown(content);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);

    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    expect(onDismiss).not.toHaveBeenCalled();
    fireEvent.click(backdrop);

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('forgets a backdrop press after pointer cancellation', () => {
    const onDismiss = vi.fn();
    render(
      <ModalBackdrop onDismiss={onDismiss}>
        <section>Modal content</section>
      </ModalBackdrop>,
    );
    const backdrop = screen.getByRole('presentation');

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerCancel(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);

    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('unmounts the overlay on backdrop click without reaching the background', () => {
    const onBackgroundClick = vi.fn();
    render(
      <BackdropDismissHarness onBackgroundClick={onBackgroundClick} />,
    );
    const backdrop = screen.getByRole('presentation');

    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);

    expect(onBackgroundClick).not.toHaveBeenCalled();

    fireEvent.click(backdrop);

    expect(screen.queryByRole('presentation')).not.toBeInTheDocument();
    expect(onBackgroundClick).not.toHaveBeenCalled();
  });
});
