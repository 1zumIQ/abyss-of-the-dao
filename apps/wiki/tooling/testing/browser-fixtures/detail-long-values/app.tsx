import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AppRouterContext } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { createFixtureAppRouter } from '@daoyuan/config/testing/fixture-app-router';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import type { WikiCharacterFacets } from '@daoyuan/content/wiki-dataset/character-facets';
import { workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import type { WikiCitedEntryLink } from '@daoyuan/content/wiki-dataset/routes';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { MODAL_FRAME_ACTION_CLASS_NAME, ModalFrame } from '@daoyuan/modal/frame';
import { MOBILE_MODAL_QUERY } from '@daoyuan/modal/layout';
import { CharacterDetailContent } from '@/features/modal/character/CharacterDetailContent';
import { characterEntryBodySource, type CharacterEntry } from '@/features/modal/character/character-entry';
import { renderMarkdownBody } from '@/shared/terms/render-markdown-body';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';

/**
 * A Workshop character in the character Modal, with its entry info
 * action where the desktop Modal places it. The spec supplies the entry's
 * text (schema-checked there) before the page loads, so one page serves every
 * case. A followed link is recorded, not navigated.
 */
type DetailFixture = Readonly<{
  title: string;
  aliases: readonly string[];
  facets: WikiCharacterFacets;
  packageTitle: string;
  citations: readonly WikiCitedEntryLink[];
}>;

declare global {
  interface Window {
    wikiDetailFixture?: DetailFixture;
  }
}

function readFixture(): DetailFixture {
  const value = window.wikiDetailFixture;
  if (!value) throw new Error('The spec sets window.wikiDetailFixture before the page loads');
  return value;
}

const fixture = readFixture();

const ENTRY_UUID = '0198c0de-0000-7000-8000-000000000001';
const RELEASE = '1.2.0';
const portraitUrl = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1536"/>')}`;
const document_: Extract<WikiEntryDocument, { kind: 'character' }> = {
  id: workshopWikiEntryId(ENTRY_UUID),
  kind: 'character',
  title: fixture.title,
  aliases: [...fixture.aliases],
  keywords: [],
  summary: '',
  body: 'Character profile.',
  images: [{
    url: portraitUrl, width: 1024, height: 1536, theme: 'default', tags: [],
    blurDataURL: '', og: { url: portraitUrl, width: 1024, height: 1536 },
  }],
  sources: [{ kind: 'workshop', releaseId: '0198c0de-0000-7000-8000-0000000000aa', entryId: ENTRY_UUID, version: RELEASE }],
  facets: fixture.facets,
};
const entry: Extract<CharacterEntry, { kind: 'workshop' }> = {
  kind: 'workshop',
  workshop: {
    packageId: 'dlc:daoyuan.template_character',
    packageTitle: fixture.packageTitle,
    document: document_,
    packageEntries: [],
    citations: fixture.citations,
    releases: [RELEASE],
  },
};
const body = renderMarkdownBody(characterEntryBodySource(entry));

function Fixture() {
  const [opened, setOpened] = useState('');
  useEffect(() => {
    const record = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link) return;
      event.preventDefault();
      setOpened(link.getAttribute('href') ?? '');
    };
    document.addEventListener('click', record, true);
    return () => document.removeEventListener('click', record, true);
  }, []);
  return <AppRouterContext.Provider value={createFixtureAppRouter('detail-long-values')}>
    <output aria-label="Followed link">{opened ? `Opened ${opened}` : ''}</output>
    <ModalFrame
      ariaLabel={fixture.title}
      dialogClassName="c-character-modal c-modal-portrait"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      onRequestClose={() => undefined}
      controls={<WorkshopInfoButton entry={entry.workshop} className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-character-modal__control-btn`} />}
    >
      <CharacterDetailContent
        entry={entry}
        body={body}
        isMobileViewport={matchMedia(MOBILE_MODAL_QUERY).matches}
      />
    </ModalFrame>
  </AppRouterContext.Provider>;
}

createRoot(document.getElementById('root')!).render(<LocaleProvider initialLocale="en"><Fixture /></LocaleProvider>);
