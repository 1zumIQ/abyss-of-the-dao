'use client';

import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Map as MapIcon, RotateCcw } from 'lucide-react';
import { characterAffiliations } from '@daoyuan/content/character/domain';
import { useTranslations } from '@daoyuan/i18n/react';
import { useModalPageScrollLock } from '@daoyuan/modal/frame';
import type { MapSize, WorldMapProps } from '@daoyuan/world-map/ui';
import type { GalleryCharacter } from '@/features/gallery/gallery';
import { messages as mapMessages } from '@daoyuan/world-map/ui/messages';
import { messages } from './messages';

function WorldMapLoading() {
  const t = useTranslations(mapMessages);
  return <p role="status" className="c-world-map__opening">{t('opening')}</p>;
}

// The map and its artwork load when a reader opens it.
const WorldMap = dynamic(() => import('@daoyuan/world-map/ui'), { ssr: false, loading: WorldMapLoading });

/** The map's entry in the phone's filter sheet, which opens it at full screen. */
export function WorldMapEntry({ selected, onOpen }: { selected: ReadonlySet<string>; onOpen: () => void }) {
  const t = useTranslations(messages);
  return (
    <button type="button" className="c-world-map-entry" data-active={selected.size > 0} onClick={onOpen}>
      <span className="c-world-map-entry__image c-world-map-thumbnail" aria-hidden="true" />
      <span className="c-world-map-entry__label">
        <strong><MapIcon aria-hidden="true" />{t('worldMap')}</strong>
        <span>{selected.size > 0 ? t('worldMapSelection', { p0: selected.size }) : t('worldMapHint')}</span>
      </span>
    </button>
  );
}

/** Keeps the page under the full-screen map from scrolling, and gives the map the room the page keeps for its scrollbar. */
function PageScrollLock() {
  useModalPageScrollLock();
  useLayoutEffect(() => {
    const { documentElement: page, body } = document;
    const room = window.innerWidth - body.getBoundingClientRect().width;
    page.style.scrollbarGutter = 'auto';
    // The page keeps its width, so nothing in it moves.
    body.style.marginInlineEnd = `${room}px`;
    return () => {
      page.style.scrollbarGutter = '';
      body.style.marginInlineEnd = '';
    };
  }, []);
  return null;
}

type GalleryMapProps = Readonly<{
  size: MapSize;
  onSizeChange: (size: MapSize) => void;
  characters: readonly GalleryCharacter[];
  /** The chosen places by name. */
  placeNames: readonly string[];
}> & Pick<WorldMapProps, 'selected' | 'onSelect' | 'resultCount' | 'residentsOf'>;

/** The gallery's map: one object that grows from a button to a minimap to the whole screen. */
export function GalleryMap({ size, onSizeChange, characters, placeNames, ...choice }: GalleryMapProps) {
  const t = useTranslations(messages);
  const mapText = useTranslations(mapMessages);
  const open = useRef<HTMLButtonElement>(null);
  const lastSize = useRef(size);
  const placed = useMemo(
    () => characters.map((character) => ({ name: character.name, affiliations: characterAffiliations(character) })),
    [characters],
  );
  const chosen = choice.selected.size > 0;
  const places = placeNames.join(t('listSeparator'));

  useEffect(() => {
    if (size === 'folded' && lastSize.current !== 'folded') open.current?.focus({ preventScroll: true });
    lastSize.current = size;
  }, [size]);

  return (
    <>
      {size === 'full' ? <><PageScrollLock /><div className="c-world-map-shade" aria-hidden="true" /></> : null}
      <section className="c-world-map c-app-entrance__panel" aria-label={t('worldMap')} data-size={size} data-picked={chosen || undefined}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || size === 'folded') return;
          event.stopPropagation();
          onSizeChange(size === 'full' ? 'mini' : 'folded');
        }}>
        <div className="c-world-map__cover c-world-map-thumbnail" aria-hidden="true" />
        {size === 'folded' ? (
          <>
            <button ref={open} type="button" className="c-world-map__open" aria-expanded="false" aria-label={chosen ? t('openMapAt', { p0: places }) : t('openMap')} onClick={() => onSizeChange('mini')}><span>{chosen ? places : t('worldMap')}</span></button>
            {chosen ? (
              <button type="button" className="c-world-map__undo" aria-label={mapText('resetMap')} title={mapText('resetMap')} onClick={() => {
                choice.onSelect(null);
                open.current?.focus({ preventScroll: true });
              }}><RotateCcw aria-hidden="true" /></button>
            ) : null}
          </>
        ) : (
          <WorldMap size={size} onSizeChange={onSizeChange} characters={placed} {...choice} />
        )}
      </section>
    </>
  );
}
