import { translate } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ModalFrame } from '@daoyuan/modal/frame';
import { modalMessages } from '@daoyuan/modal/messages';

import {
  EntryInfoButton,
  EntryInfoDescription,
  EntryInfoRelease,
  EntryInfoSection,
  EntryInfoWork,
  type EntryInfoCover,
} from './index';

const t = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);
const cover: EntryInfoCover = {
  url: 'https://assets.example/cover.webp', blurDataURL: 'data:image/webp;base64,AAAA',
};

const work = (shown: EntryInfoCover | null) => (
  <EntryInfoWork packageId="dlc:daoyuan.snow" title="Snow" cover={shown} name="Snow" />
);

describe('an entry’s info card', () => {
  it('opens from its button with every part labelled', () => {
    render(
      <EntryInfoButton>
        <EntryInfoDescription>What it is about.</EntryInfoDescription>
        <EntryInfoRelease version="1.2.0" />
        <EntryInfoSection label="References" count={1}><ul><li><a href="/other">Other</a></li></ul></EntryInfoSection>
      </EntryInfoButton>,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: t('entryInfo') }));

    const card = screen.getByRole('dialog', { name: t('entryInfo') });
    for (const [label, value] of [
      [t('entryDescription'), 'What it is about.'], [t('entryRelease'), '1.2.0'], ['References', 'Other'],
    ]) {
      expect(within(card).getByText(label!)).toBeInTheDocument();
      expect(within(card).getByText(value!)).toBeInTheDocument();
    }
  });

  it('closes on Escape over a Modal and leaves the Modal open', () => {
    const onRequestClose = vi.fn();
    render(
      <ModalFrame ariaLabel="Entry" onRequestClose={onRequestClose} controls={<EntryInfoButton>{work(null)}</EntryInfoButton>}>
        Body
      </ModalFrame>,
    );
    const button = screen.getByRole('button', { name: t('entryInfo') });
    fireEvent.click(button);

    fireEvent.keyDown(screen.getByRole('dialog', { name: t('entryInfo') }), { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: t('entryInfo') })).not.toBeInTheDocument();
    expect(onRequestClose).not.toHaveBeenCalled();
  });
});

describe('the work of an entry', () => {
  const show = (shown: EntryInfoCover | null) => render(<dl>{work(shown)}</dl>);

  it('shows its cover', () => {
    show(cover);
    expect(screen.getByAltText('')).toHaveAttribute('src', cover.url);
  });

  it('shows the first character of its title without a cover', () => {
    show(null);
    expect(screen.queryByAltText('')).not.toBeInTheDocument();
    expect(screen.getByText('S')).toBeInTheDocument();
  });

  it('goes back to the first character when the cover fails to load', () => {
    show(cover);
    fireEvent.error(screen.getByAltText(''));
    expect(screen.getByAltText('')).not.toBeVisible();
    expect(screen.getByText('S')).toBeInTheDocument();
  });
});
