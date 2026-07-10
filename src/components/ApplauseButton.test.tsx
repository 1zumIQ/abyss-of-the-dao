import { fireEvent, render, screen } from '@testing-library/react';
import { ApplauseStore, type ApplauseClientEnvironment } from '../applause/client-store';
import { ApplauseButton, formatCompactApplauseCount, formatFullApplauseCount } from './ApplauseButton';
import { ApplauseProvider } from './ApplauseProvider';

describe('applause count formatting', () => {
  it.each([
    [9_999, '9999'],
    [10_000, '1万'],
    [12_000, '1.2万'],
    [100_000, '10万'],
    [100_000_000, '1亿'],
    [120_000_000, '1.2亿'],
  ])('formats %d as %s on cards', (value, expected) => {
    expect(formatCompactApplauseCount(value)).toBe(expected);
  });

  it('keeps full exact formatting outside cards', () => {
    expect(formatFullApplauseCount(120_000_000)).toBe('120,000,000');
  });

  it('increments immediately and stops the surrounding card click', () => {
    const parentClick = jest.fn();
    const env: ApplauseClientEnvironment = {
      fetch: jest.fn() as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clearTimeout: () => undefined,
    };
    const store = new ApplauseStore(env);
    const { container } = render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <div onClick={parentClick}>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} compact />
        </div>
      </ApplauseProvider>,
    );
    expect(container.querySelector('.lucide-heart-plus')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /为 林若悠 鼓掌/ }));
    expect(screen.getByRole('button', { name: /当前计数\+1/ })).toHaveTextContent('+1');
    expect(parentClick).not.toHaveBeenCalled();
  });
});
