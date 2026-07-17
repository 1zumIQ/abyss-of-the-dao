import { fireEvent, render, screen } from '@testing-library/react';
import { ModalBackdrop } from './ModalBackdrop';

describe('ModalBackdrop', () => {
  it('dismisses only when the pointer press starts and ends on the backdrop', () => {
    const onDismiss = jest.fn();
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
    fireEvent.pointerDown(content);
    fireEvent.pointerUp(backdrop!);

    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.pointerDown(backdrop!);
    fireEvent.pointerUp(backdrop!);

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('forgets a backdrop press after pointer cancellation', () => {
    const onDismiss = jest.fn();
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

    expect(onDismiss).not.toHaveBeenCalled();
  });
});
