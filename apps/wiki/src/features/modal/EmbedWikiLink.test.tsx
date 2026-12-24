import { messages as modalCopy } from '@/features/modal/messages';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { EmbedWikiLink } from "./EmbedWikiLink";

describe('embed wiki link', () => {
  it('renders the external wiki link contract', () => {
    render(<EmbedWikiLink href="/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0" />);

    expect(screen.getByRole('link', { name: modalCopy.en.openInWiki })).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(screen.getByRole('link', { name: modalCopy.en.openInWiki })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: modalCopy.en.openInWiki })).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
