import { fireEvent, render, screen } from '@testing-library/react';
import { ModalBackdrop } from './ModalBackdrop';

describe('ModalBackdrop', () => {
  it('dismisses only after a completed click on the backdrop itself', () => {
    const onDismiss = jest.fn();
    const { container } = render(
      <ModalBackdrop onDismiss={onDismiss}>
        <section data-testid="modal-content">Modal content</section>
      </ModalBackdrop>,
    );
    const backdrop = container.querySelector<HTMLElement>('.l-modal-backdrop');
    expect(backdrop).not.toBeNull();

    fireEvent.mouseDown(backdrop!);
    fireEvent.mouseUp(backdrop!);
    fireEvent.click(screen.getByTestId('modal-content'));

    expect(onDismiss).not.toHaveBeenCalled();

    fireEvent.click(backdrop!);

    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
