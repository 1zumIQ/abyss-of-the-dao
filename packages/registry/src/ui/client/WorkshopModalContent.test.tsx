/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { decodeIframeToParentEmbedMessage } from '@daoyuan/embed/protocol/messages';
import { modalMessages } from '@daoyuan/modal/messages';
import { registryMessages } from '@daoyuan/registry/messages';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '@daoyuan/registry/testing/modal-asset-fixture';

import { WorkshopModalContent } from './WorkshopModalContent';
import { WorkshopEntryModalContent } from './WorkshopEntryModalContent';

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);
const modalT = (key: keyof typeof modalMessages.en, parameters?: MessageParameters) =>
  translate(modalMessages, 'en', key, parameters);
/** The accessible name of the numbered control for one image, e.g. "portrait 2". */
const numbered = (kind: 'portrait' | 'image', index: number) =>
  modalT('numberedImage', { kind: modalT(kind), index });

function themedImage(theme: string, comment: string) {
  return {
    url: `https://assets.example/${theme}.webp`,
    theme,
    tags: [],
    comment,
  };
}

const themedImages = [
  themedImage('default', '默认立绘'),
  themedImage('nai', 'NAI 立绘'),
  themedImage('wedding', '婚服立绘'),
  themedImage('female', '女版立绘'),
  themedImage('special', '特殊立绘'),
] satisfies ReturnType<typeof createWorkshopModalTestDocument>['images'];

const DISPLAY_NAME = createWorkshopModalTestDocument().displayName;
const BODY_HEADING = '来自 Workshop 的正文';
const DETAIL_HREF = '/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0';

const originalMatchMedia = window.matchMedia;

function useMobileViewport() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 45rem)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function asset(
  entryType: 'character' | 'worldbook',
  images?: ReturnType<typeof createWorkshopModalTestDocument>['images'],
) {
  const document = createWorkshopModalTestDocument();
  return workshopModalAssetCodecV4.encode({
    type: 'workshop',
    packageId: workshopModalTestIds.packageId,
    version: workshopModalTestIds.version,
    entryId: workshopModalTestIds.entryId,
    entryType,
    document: { ...document, images: images ?? document.images },
  });
}

function expectNoStepButtons() {
  expect(screen.queryByRole('button', { name: modalT('previousImage') })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: modalT('nextImage') })).not.toBeInTheDocument();
}

describe('WorkshopModalContent', () => {
  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.restoreAllMocks();
  });

  describe('character entry', () => {
    it('names the dialog after the entry and shows its type, body and first portrait', async () => {
      render(<WorkshopModalContent asset={asset('character')} />);

      expect(screen.getByRole('dialog', { name: DISPLAY_NAME })).toBeInTheDocument();
      expect(screen.getByText(entryKindLabel('character', 'en'))).toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: BODY_HEADING })).toBeInTheDocument();
      expect(screen.getByRole('img', { name: '云海立绘' })).toHaveAttribute('src', workshopModalTestIds.imageUrl);
    });

    it('switches portraits by index without step buttons or theme switches', () => {
      render(<WorkshopModalContent asset={asset('character')} />);

      fireEvent.click(screen.getByRole('button', { name: numbered('portrait', 2) }));

      expect(screen.getByRole('img', { name: '夜景' })).toHaveAttribute('src', workshopModalTestIds.alternateImageUrl);
      expectNoStepButtons();
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    });

    it('opens the release page in a new window from the detail link', () => {
      render(<WorkshopModalContent asset={asset('character')} />);

      const detailLink = screen.getByRole('link', { name: t('view_this_version_in_workshop_opens_in_a_new_window') });
      expect(detailLink).toHaveAttribute('href', DETAIL_HREF);
      expect(detailLink).toHaveAttribute('target', '_blank');
      expect(detailLink).toHaveAttribute('rel', 'noopener noreferrer');
      expect(detailLink).toHaveAttribute('title', t('view_this_version_in_workshop'));
    });

    it('offers no Wiki actions', () => {
      render(<WorkshopModalContent asset={asset('character')} />);

      // Wiki action copy lives in other packages' catalogs, so the names are matched by keyword.
      expect(screen.queryByRole('button', { name: /Applause|Share|Favorite|Install/u })).not.toBeInTheDocument();
    });

    it('asks the embedding page to close when the reader closes the details', () => {
      const postMessage = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => undefined);
      render(<WorkshopModalContent asset={asset('character')} />);
      postMessage.mockClear();

      fireEvent.click(screen.getByRole('button', { name: modalT('closeDetails') }));

      expect(postMessage).toHaveBeenCalledOnce();
      expect(decodeIframeToParentEmbedMessage(postMessage.mock.calls[0]?.[0])).toMatchObject({ type: 'close' });
    });

    it('groups character themes into index buttons and portrait switches', () => {
      render(<WorkshopModalContent asset={asset('character', themedImages)} />);

      const indexSwitch = screen.getByRole('group', { name: modalT('switchImage', { kind: modalT('portrait') }) });
      expect(within(indexSwitch).getAllByRole('button')).toHaveLength(3);
      expect(screen.getByRole('switch', { name: modalT('useFemale') })).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: modalT('useSpecial') })).toBeInTheDocument();
      expectNoStepButtons();
    });

    it('shows the chosen index portrait', () => {
      render(<WorkshopModalContent asset={asset('character', themedImages)} />);

      const indexSwitch = screen.getByRole('group', { name: modalT('switchImage', { kind: modalT('portrait') }) });
      fireEvent.click(within(indexSwitch).getByRole('button', { name: numbered('portrait', 3) }));

      expect(screen.getByRole('img', { name: '婚服立绘' })).toHaveAttribute('src', 'https://assets.example/wedding.webp');
    });

    it('turns a theme switch on and off between the themed and default portraits', () => {
      render(<WorkshopModalContent asset={asset('character', themedImages)} />);
      const female = screen.getByRole('switch', { name: modalT('useFemale') });

      fireEvent.click(female);
      expect(screen.getByRole('img', { name: '女版立绘' })).toHaveAttribute('src', 'https://assets.example/female.webp');

      fireEvent.click(female);
      expect(screen.getByRole('img', { name: '默认立绘' })).toHaveAttribute('src', 'https://assets.example/default.webp');
    });

    it('shows the special portrait from its switch', () => {
      render(<WorkshopModalContent asset={asset('character', themedImages)} />);

      fireEvent.click(screen.getByRole('switch', { name: modalT('useSpecial') }));

      expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute('src', 'https://assets.example/special.webp');
    });
  });

  describe('worldbook entry', () => {
    it('labels the worldbook in the release page without linking back to that page', () => {
      const entry = asset('worldbook', themedImages);
      render(<WorkshopEntryModalContent
        asset={entry.data}
        work={{ packageId: entry.data.packageId, version: entry.data.version, name: 'Cloud Guest', cover: null }}
        onRequestClose={() => undefined}
      />);

      expect(screen.getByRole('dialog', { name: DISPLAY_NAME })).toBeInTheDocument();
      expect(screen.getByText(entryKindLabel('worldbook', 'en'))).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: t('view_this_version_in_workshop_opens_in_a_new_window') }))
        .not.toBeInTheDocument();
    });

    it('offers index-only image controls', () => {
      render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

      const indexSwitch = screen.getByRole('group', { name: modalT('switchImage', { kind: modalT('image') }) });
      expect(within(indexSwitch).getAllByRole('button')).toHaveLength(5);
      expect(screen.queryByRole('switch')).not.toBeInTheDocument();
      expectNoStepButtons();
    });

    it('shows the chosen image', () => {
      render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

      const indexSwitch = screen.getByRole('group', { name: modalT('switchImage', { kind: modalT('image') }) });
      fireEvent.click(within(indexSwitch).getByRole('button', { name: numbered('image', 5) }));

      expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute('src', 'https://assets.example/special.webp');
    });

    it('keeps the body closed on a phone behind the Lore read toggle', () => {
      useMobileViewport();
      render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

      expect(screen.getByRole('button', { name: modalT('readEntry') })).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: modalT('readBody') })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('expand_entry_content') })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: BODY_HEADING })).not.toBeInTheDocument();
    });

    it('opens the body from the read toggle and keeps focus on it for closing', async () => {
      useMobileViewport();
      render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);
      const toggle = screen.getByRole('button', { name: modalT('readEntry') });

      toggle.focus();
      fireEvent.click(toggle);

      expect(toggle).toHaveAccessibleName(modalT('hideEntry'));
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(toggle).toHaveFocus();
      expect(await screen.findByRole('heading', { name: BODY_HEADING })).toBeInTheDocument();
    });

    it('falls back to a plain reading surface when the entry has no images', async () => {
      render(<WorkshopModalContent asset={asset('worldbook', [])} />);

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: BODY_HEADING })).toBeInTheDocument();
    });
  });
});
