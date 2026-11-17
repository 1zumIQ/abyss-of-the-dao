/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from '../../messages';
import { AuthoringMarkdownPreview } from './AuthoringMarkdownPreview';

const props = {
  assets: [],
  className: 'preview',
  emptyClassName: 'empty',
  emptyMessage: '尚为空',
  label: 'Markdown preview',
};

function renderEdits(...values: readonly string[]) {
  const view = render(<AuthoringMarkdownPreview {...props} value={values[0]!} />);
  for (const value of values.slice(1)) view.rerender(<AuthoringMarkdownPreview {...props} value={value} />);
  return view;
}

describe('AuthoringMarkdownPreview updates', () => {
  it('renders only the latest text after consecutive changes', async () => {
    renderEdits('# Original', '# Intermediate', '# Latest');

    expect(await screen.findByRole('heading', { name: 'Latest' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Original' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Intermediate' })).not.toBeInTheDocument();
  });

  it('keeps blocking unauthorized images in updated text', async () => {
    renderEdits('# Original', '# Latest\n\n![Private](assets/private.webp)');

    expect(await screen.findByRole('note'))
      .toHaveTextContent(translate(messages, 'en', 'markdownpreviewcontent.unauthorizedImage', { value1: 'Private' }));
    expect(screen.queryByRole('img', { name: 'Private' })).not.toBeInTheDocument();
  });

  it('shows the empty message once the text is cleared', async () => {
    renderEdits('# Original', '');

    await waitFor(() => expect(screen.getByLabelText(props.label)).toHaveTextContent(props.emptyMessage));
  });
});
