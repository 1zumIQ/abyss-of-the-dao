import { render, screen, waitFor } from '@testing-library/react';
import { InertApplauseStore } from '../applause/inert-client-store';
import { ApplauseEmbedTrigger } from './ApplauseEmbedTrigger';
import { ApplauseProvider } from './ApplauseProvider';
import { ToastProvider } from './ToastProvider';

describe('ApplauseEmbedTrigger', () => {
  it('publishes state through callbacks while keeping the native button visually empty', async () => {
    const onAction = jest.fn();
    const onFeedbackPresentationChange = jest.fn();
    const onStateChange = jest.fn();

    render(
      <ToastProvider>
        <ApplauseProvider store={new InertApplauseStore()} enableLifecycle={false}>
          <ApplauseEmbedTrigger
            character={{ id: 2, name: '林雪' }}
            onAction={onAction}
            onFeedbackPresentationChange={onFeedbackPresentationChange}
            onStateChange={onStateChange}
          />
        </ApplauseProvider>
      </ToastProvider>,
    );

    const trigger = screen.getByRole('button', { name: '为 林雪 点赞' });
    expect(trigger).toHaveClass('c-applause-embed__trigger');
    expect(trigger).toBeEmptyDOMElement();
    expect(trigger).not.toHaveAttribute('aria-controls');
    expect(trigger).not.toHaveAttribute('aria-expanded');
    expect(onAction).not.toHaveBeenCalled();
    expect(onFeedbackPresentationChange).not.toHaveBeenCalled();
    await waitFor(() => expect(onStateChange).toHaveBeenLastCalledWith({
      busy: false,
      disabled: false,
      holdState: 'idle',
    }));
  });
});
