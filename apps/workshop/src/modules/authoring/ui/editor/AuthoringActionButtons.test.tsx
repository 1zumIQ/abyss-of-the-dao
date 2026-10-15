/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EditorBackButton } from './EditorBackButton';
import { LoadMoreFindingsButton } from './LoadMoreFindingsButton';

describe('Authoring editor action buttons', () => {
  it('loads another findings page through its action', () => {
    const onLoad = vi.fn();
    render(
      <LoadMoreFindingsButton
        displayed={3}
        total={8}
        pending={false}
        onLoad={onLoad}
      />,
    );

    fireEvent.click(screen.getByRole('button', {
      name: /^Load more issues/,
    }));

    expect(onLoad).toHaveBeenCalledOnce();
  });

  it('disables findings pagination while loading', () => {
    const onLoad = vi.fn();
    render(
      <LoadMoreFindingsButton
        displayed={3}
        total={8}
        pending
        onLoad={onLoad}
      />,
    );

    const button = screen.getByRole('button', {
      name: /^Loading more issues/,
    });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onLoad).not.toHaveBeenCalled();
  });

  it('returns from a nested editor detail through its callback', () => {
    const onClick = vi.fn();
    render(<EditorBackButton className="test-back" onClick={onClick} />);

    fireEvent.click(screen.getByRole('button', { name: "Back" }));

    expect(onClick).toHaveBeenCalledOnce();
  });
});
