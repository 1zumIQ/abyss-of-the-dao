'use client';

import dynamic from 'next/dynamic';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Map as MapIcon, RotateCcw } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { useModalPageScrollLock } from '@daoyuan/modal/frame/page-scroll-lock';
import type { MapSize, WorldMapProps } from '@daoyuan/world-map/ui';
import { characterAffiliations } from '@daoyuan/content/character/domain';
import { characterLocations, LOCATION_IDS, LOCATIONS, type MapCharacter } from '@daoyuan/world-map/atlas';
import type { GalleryCharacter } from '@/features/gallery/gallery';
import { messages as mapMessages } from '@daoyuan/world-map/ui/messages';
import { MapOpening } from '@daoyuan/world-map/ui/opening';
import { messages } from './messages';
import './world-map-filter.css';

const onMap = (character: GalleryCharacter): MapCharacter => ({ name: character.name, affiliations: characterAffiliations(character) });

export function selectedPlaces(selection: readonly string[]) {
  const named = new Set(selection);
  return new Set(LOCATION_IDS.filter((id) => named.has(id)));
}

export const placeName = (id: string) => LOCATIONS.get(id)?.name;

export function inPlaces(locationIds: ReadonlySet<string>) {
  return (character: GalleryCharacter) => {
    for (const id of characterLocations(onMap(character))) if (locationIds.has(id)) return true;
    return false;
  };
}

// The map and its artwork load when a reader opens it.
const WorldMap = dynamic(() => import('@daoyuan/world-map/ui'), { ssr: false });

/** The map, and what stands in for it until it has something to show. */
function OpenMap(props: Omit<WorldMapProps, 'onReady'>) {
  const [ready, setReady] = useState(false);
  return (
    <>
      <WorldMap {...props} onReady={() => { setReady(true); }} />
      <MapOpening ready={ready} />
    </>
  );
}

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
  const placed = useMemo(() => characters.map(onMap), [characters]);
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
          <OpenMap size={size} onSizeChange={onSizeChange} characters={placed} {...choice} />
        )}
      </section>
    </>
  );
}
