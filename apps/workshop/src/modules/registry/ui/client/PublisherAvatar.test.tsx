/** @vitest-environment jsdom */

import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PublisherAvatar } from './PublisherAvatar';

const avatarUrl = 'https://cdn.discordapp.com/avatars/123/abc.webp';
const anotherAvatarUrl = 'https://cdn.discordapp.com/avatars/123/def.webp';

describe.each(['profile', 'byline'] as const)('PublisherAvatar %s', (variant) => {
  it('renders the avatar image without leaking referrer', () => {
    const view = render(
      <PublisherAvatar variant={variant} avatarUrl={avatarUrl} displayName="雪坊" />,
    );

    const image = view.container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', avatarUrl);
    expect(image).toHaveAttribute('referrerPolicy', 'no-referrer');
  });

  it('falls back to the monogram after an image load error', () => {
    const view = render(
      <PublisherAvatar variant={variant} avatarUrl={avatarUrl} displayName="雪坊" />,
    );
    const image = view.container.querySelector('img');
    if (!image) throw new TypeError('Expected avatar image');

    fireEvent.error(image);

    expect(view.container.querySelector('img')).toBeNull();
    expect(view.container.textContent).toBe('雪');
  });

  it('tries the image again when the avatar URL changes after a failure', () => {
    const view = render(
      <PublisherAvatar variant={variant} avatarUrl={avatarUrl} displayName="雪坊" />,
    );
    const image = view.container.querySelector('img');
    if (!image) throw new TypeError('Expected avatar image');
    fireEvent.error(image);
    expect(view.container.querySelector('img')).toBeNull();

    view.rerender(
      <PublisherAvatar variant={variant} avatarUrl={anotherAvatarUrl} displayName="雪坊" />,
    );

    expect(view.container.querySelector('img'))
      .toHaveAttribute('src', anotherAvatarUrl);
  });

  it('renders the monogram when the publisher has no avatar', () => {
    const view = render(
      <PublisherAvatar variant={variant} avatarUrl={null} displayName="雪坊" />,
    );

    expect(view.container.querySelector('img')).toBeNull();
    expect(view.container.textContent).toBe('雪');
  });
});
