/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublisherAvatar } from './PublisherAvatar';

const avatarUrl = 'https://cdn.discordapp.com/avatars/123/abc.webp';
const anotherAvatarUrl = 'https://cdn.discordapp.com/avatars/123/def.webp';

// The avatar is decorative (the publisher's name sits beside it), so its image has empty alt text.
const avatarImage = () => screen.queryByAltText('');

describe('PublisherAvatar', () => {
  it('renders the avatar image without leaking referrer', () => {
    render(<PublisherAvatar avatarUrl={avatarUrl} displayName="雪坊" />);

    expect(avatarImage()).toHaveAttribute('src', avatarUrl);
    expect(avatarImage()).toHaveAttribute('referrerPolicy', 'no-referrer');
  });

  it('falls back to the monogram after an image load error', () => {
    render(<PublisherAvatar avatarUrl={avatarUrl} displayName="雪坊" />);

    fireEvent.error(screen.getByAltText(''));

    expect(avatarImage()).not.toBeInTheDocument();
    expect(screen.getByText('雪')).toBeVisible();
  });

  it('tries the image again when the avatar URL changes after a failure', () => {
    const view = render(<PublisherAvatar avatarUrl={avatarUrl} displayName="雪坊" />);
    fireEvent.error(screen.getByAltText(''));

    view.rerender(<PublisherAvatar avatarUrl={anotherAvatarUrl} displayName="雪坊" />);

    expect(avatarImage()).toHaveAttribute('src', anotherAvatarUrl);
  });

  it('renders the monogram when the publisher has no avatar', () => {
    render(<PublisherAvatar avatarUrl={null} displayName="雪坊" />);

    expect(avatarImage()).not.toBeInTheDocument();
    expect(screen.getByText('雪')).toBeVisible();
  });
});
