import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EmbedError from './error';
import EmbedNotFound from './not-found';
import { postEmbedClose } from '@/modules/catalog/modal/embed/client';

jest.mock('@/modules/catalog/modal/embed/client', () => {
  const postEmbedClose = jest.fn();
  return {
    EmbedCloseSurface: ({
      title,
      description,
    }: {
      title: string;
      description: string;
    }) => (
      <button type="button" aria-label="关闭嵌入窗口" onClick={postEmbedClose}>
        <span>{title}</span>
        <span>{description}</span>
      </button>
    ),
    EmbedModalBridge: ({ children, canonicalPath }: { children: React.ReactNode; canonicalPath: string }) => (
      <div data-testid="embed-bridge" data-canonical-path={canonicalPath}>
        {children}
      </div>
    ),
    postEmbedClose,
  };
});

describe('embed route error states', () => {
  beforeEach(() => {
    jest.mocked(postEmbedClose).mockClear();
  });

  it('renders a click-anywhere close surface for embed 404 pages', async () => {
    const user = userEvent.setup();

    render(<EmbedNotFound />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/not-found');
    await user.click(screen.getByRole('button', { name: '关闭嵌入窗口' }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });

  it('renders a click-anywhere close surface for embed error pages', async () => {
    const user = userEvent.setup();

    render(<EmbedError error={new Error('boom')} unstable_retry={jest.fn()} />);

    expect(screen.getByTestId('embed-bridge')).toHaveAttribute('data-canonical-path', '/embed/error');
    await user.click(screen.getByRole('button', { name: '关闭嵌入窗口' }));

    expect(postEmbedClose).toHaveBeenCalledTimes(1);
  });
});
