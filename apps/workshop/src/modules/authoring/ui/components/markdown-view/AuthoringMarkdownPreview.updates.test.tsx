/** @vitest-environment jsdom */

import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';

describe('AuthoringMarkdownPreview updates', () => {
  it('renders the latest text after consecutive changes and continues blocking unauthorized resources', async () => {
    const props = {
      assets: [],
      className: 'preview',
      emptyClassName: 'empty',
      emptyMessage: '尚为空',
      label: 'Markdown preview',
    };
    const view = render(<AuthoringMarkdownPreview {...props} value="# Original" />);
    expect(screen.getByRole('heading', { name: 'Original' })).toBeInTheDocument();

    view.rerender(<AuthoringMarkdownPreview {...props} value="# Intermediate" />);
    view.rerender(<AuthoringMarkdownPreview {...props} value={'# Latest\n\n![Private](assets/private.webp)'} />);

    expect(await screen.findByRole('heading', { name: 'Latest' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Original' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Intermediate' })).not.toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('Unauthorized image');
    expect(screen.queryByRole('img', { name: 'Private' })).not.toBeInTheDocument();

    view.rerender(<AuthoringMarkdownPreview {...props} value="" />);
    await waitFor(() => expect(screen.getByLabelText("Markdown preview")).toHaveTextContent('尚为空'));
  });
});
