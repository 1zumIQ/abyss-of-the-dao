import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { translate } from '@daoyuan/i18n/core';
import { messages } from '@/shared/character/messages';
import type { CharacterRecord } from '@daoyuan/content/character/domain/contracts';

import {
  ModalInteractionProvider,
  useModalInteractionSelector,
  type ModalInteractionState,
} from '@/features/modal/navigation/ModalInteractionProvider';
import { CharacterEntryFacts } from './CharacterEntryFacts';

afterEach(cleanup);

const lin = {
  id: 1,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  enabled: true,
  sourceComment: '详细人物:林若悠',
  affiliation: '玉灵宫',
  identity: '玉灵宫圣女',
  position: '',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  appearance: '',
  personality: '',
  ability: '',
  deeds: '',
  rawText: '林若悠',
  images: [],
} satisfies CharacterRecord;

const selectBackground = (state: ModalInteractionState) => `${state.backgroundSearch ?? ''}|${state.closeToPath ?? ''}`;

function Background() {
  return <output data-testid="background">{useModalInteractionSelector(selectBackground)}</output>;
}

function renderFacts(initialState: Partial<ModalInteractionState>) {
  render(
    <ModalInteractionProvider initialState={initialState}>
      <CharacterEntryFacts entry={{ kind: 'builtin', version: 'v55', character: lin }} />
      <Background />
    </ModalInteractionProvider>,
  );
}

describe('CharacterEntryFacts', () => {
  it('filters the gallery open behind a gallery modal in place, and closes back to it filtered', () => {
    renderFacts({ variant: 'gallery', galleryPath: '/v55' });

    fireEvent.click(screen.getByRole('button', { name: translate(messages, 'en', 'filterGallery', { p0: '仙界' }) }));

    const world = new URLSearchParams({ world: '仙界' }).toString();
    expect(screen.getByTestId('background')).toHaveTextContent(`?${world}|/v55?${world}`);
  });

  it('opens the filtered gallery where no gallery is open behind it', () => {
    renderFacts({ variant: 'gallery' });

    expect(screen.getByRole('link', { name: translate(messages, 'en', 'filterGallery', { p0: '仙界' }) }))
      .toHaveAttribute('href', `/v55?${new URLSearchParams({ world: '仙界' }).toString()}`);
  });

  it('opens the filtered gallery from a modal over a share landing', () => {
    renderFacts({
      variant: 'gallery',
      galleryPath: '/v55',
      shareLanding: { name: '林若悠', version: 'v55' } as ModalInteractionState['shareLanding'],
    });

    expect(screen.getByRole('link', { name: translate(messages, 'en', 'filterGallery', { p0: '仙界' }) })).toBeInTheDocument();
  });
});
