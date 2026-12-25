'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ArrowRight, ChevronsDown, ChevronsUp, Maximize2, Minimize2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { characterLocations, DISTANCES, LANDS, LOCATIONS, PLACES, type Land, type MapCharacter, type Place } from '@daoyuan/world-map/atlas';
import { messages } from './messages';
import { openGraphics } from './render/graphics';
import { boundsOf, meets } from './stage/bounds';
import { REALM_BORDER } from './stage/camera';
import { createScene, type Scene, type Sight } from './stage/scene';

/** The map is one object that grows from a button, which its page draws, to a minimap to the whole screen. */
export type MapSize = 'folded' | 'mini' | 'full';

/** A character the inscription names, with the way to its page. */
export type Resident = Readonly<{ name: string; href: string; onOpen: () => void; onIntent: () => void }>;

export type WorldMapProps = Readonly<{
  size: Exclude<MapSize, 'folded'>;
  onSizeChange: (size: MapSize) => void;
  /** The characters the map may still filter: all that pass every other filter. */
  characters: readonly MapCharacter[];
  /** Location ids, as the atlas names them. The map chooses one at a time; an older link may name several. */
  selected: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  /** Characters every filter together leaves. */
  resultCount: number;
  /** Some of them who live at a location, for its inscription. */
  residentsOf: (id: string) => readonly Resident[];
}>;

const MORTAL_WORLD = '玄天界';
const placeAt = new Map(PLACES.map(({ id, at }) => [id, at]));

/** CSS pixels between press and release from which a click was a drag. */
const DRAGGED = 5;
/** What one press of a zoom button does. */
const ZOOM_STEP = 1.8;
/** The inscription appears stroke by stroke: its characters, then its residents. */
const strokeDelay = (index: number): CSSProperties => ({ animationDelay: `${120 + index * 110}ms` });
const residentDelay = (index: number): CSSProperties => ({ animationDelay: `${420 + index * 60}ms` });

/** The recorded distances from a place, drawn to scale; a place known only by its distance gets the circle it lies on. */
function DistanceLines({ place }: { place: Place | undefined }) {
  const statements = place ? DISTANCES.filter(({ from, to }) => from === place.id || to === place.id) : [];
  return (
    <svg className="c-world-map__lines" aria-hidden="true" preserveAspectRatio="none">
      {statements.map(({ from, to, distance, quote }) => {
        const [start, end] = [placeAt.get(from), placeAt.get(to)];
        if (!end) return null;
        return start
          ? <line key={from + quote} x1={start[0]} y1={-start[1]} x2={end[0]} y2={-end[1]} />
          : <circle key={from + quote} cx={end[0]} cy={-end[1]} r={distance} />;
      })}
    </svg>
  );
}

/** The land around a location, or what shows the location itself: while none of it is in sight, the inscription steps aside. */
function regionBounds(id: string | null) {
  const location = id === null ? undefined : LOCATIONS.get(id);
  if (!location) return null;
  return boundsOf('seat' in location && location.land ? location.land : location.id);
}

/** Where a location lies, as the inscription signs it. */
function seatOf(location: Land | Place): string {
  if (!('seat' in location)) return location.bearing ?? MORTAL_WORLD;
  const land = location.land ? LOCATIONS.get(location.land)?.name : undefined;
  return land ? `${land}　${location.seat}` : location.seat;
}

/** Full screen, a location is told on the picture itself, as an inscription stands on a painted scroll. */
function Tale({ location, resultCount, residents, onDone, onDeselect }: Readonly<{
  location: Land | Place;
  residents: readonly Resident[];
  onDone: () => void;
  onDeselect: () => void;
}> & Pick<WorldMapProps, 'resultCount'>) {
  const t = useTranslations(messages);
  return (
    <article className="c-world-map__tale" aria-label={location.name} data-overlay="tale">
      <div className="c-world-map__tale-title" data-length={location.name.length}>
        <h3 aria-label={location.name}>{Array.from(location.name).map((character, index) => <span key={index} aria-hidden="true" style={strokeDelay(index)}>{character}</span>)}</h3>
        <p className="c-world-map__tale-seat">{seatOf(location)}</p>
      </div>
      <div className="c-world-map__tale-body">
        <p className="c-world-map__tale-scene">{location.scene}</p>
        {residents.length > 0 ? (
          <ul className="c-world-map__residents">
            {residents.map(({ name, href, onOpen, onIntent }, index) => (
              <li key={href} style={residentDelay(index)}>
                <a className="c-world-map__resident" href={href} aria-label={name} onPointerEnter={onIntent} onFocus={onIntent} onClick={(event) => {
                  if (!isPlainPrimaryClick(event)) return;
                  event.preventDefault();
                  onOpen();
                }}>{name.split('·')[0]}</a>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="c-world-map__tale-actions">
          <button type="button" className="c-world-map__show" onClick={onDone}><span>{resultCount === 1 ? t('showOne') : t('show', { p0: resultCount })}</span><ArrowRight aria-hidden="true" /></button>
          <button type="button" className="c-world-map__deselect" onClick={onDeselect}>{t('deselect')}</button>
        </div>
      </div>
    </article>
  );
}

/** The open map, small or full screen: it fills the element with `data-size` that holds it. */
export default function WorldMap({ size, onSizeChange, characters, selected, onSelect, resultCount, residentsOf }: WorldMapProps) {
  const t = useTranslations(messages);
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(null);
  const range = useRef<HTMLInputElement>(null);
  const pressed = useRef({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);

  const [chosen = null] = selected;
  const location = chosen === null ? undefined : LOCATIONS.get(chosen);
  const place = location && 'seat' in location ? location : undefined;
  const chosenNow = useRef(chosen);

  /** How many live at each location. The places where most do are the first to be named. */
  const people = useMemo(() => {
    const living = new Map<string, number>();
    for (const character of characters) {
      for (const id of characterLocations(character)) living.set(id, (living.get(id) ?? 0) + 1);
    }
    return living;
  }, [characters]);

  useEffect(() => {
    if (!stage.current) return undefined;
    const host = stage.current.parentElement;
    const onSight = ({ nearness, ground }: Sight) => {
      const bounds = regionBounds(chosenNow.current);
      host?.setAttribute('data-realm', (ground[1] + ground[3]) / 2 > REALM_BORDER ? 'immortal' : 'mortal');
      host?.toggleAttribute('data-away', bounds !== null && !meets(bounds, ground));
      if (range.current) range.current.value = String(nearness * 100);
    };
    const made = createScene(stage.current, openGraphics, { onReady: () => setReady(true), onSight });
    scene.current = made;
    return () => { made.close(); };
  }, []);

  useEffect(() => {
    const before = chosenNow.current;
    chosenNow.current = chosen;
    if (chosen !== null) scene.current?.visit(chosen);
    else if (before !== null) scene.current?.release();
  }, [chosen]);
  useEffect(() => {
    scene.current?.resize();
    stage.current?.focus({ preventScroll: true });
  }, [size]);

  /** Choosing the chosen location again lets go of it. */
  const choose = (id: string) => {
    if (selected.has(id)) onSelect(null);
    else if (people.has(id)) onSelect(id);
  };
  const deselect = () => {
    onSelect(null);
    stage.current?.focus({ preventScroll: true });
  };
  /** The location that a mark or a name stands for. */
  const namedBy = (target: Element) => {
    const named = target.closest<HTMLElement>('[data-mark], [data-land]');
    return named?.dataset.mark ?? named?.dataset.land ?? null;
  };
  const under = (event: MouseEvent<HTMLDivElement>) => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return scene.current?.under(event.clientX - left, event.clientY - top) ?? null;
  };
  /** What lights up is what a click chooses, so nothing does where nobody lives, nor what is chosen already. */
  const point = (id: string | null) => { scene.current?.point(id, id !== null && people.has(id) && !selected.has(id)); };
  /** The picture chooses as its marks and names do, but keeps what is chosen; ground that stands for nothing lets go of it. */
  const chooseUnder = (event: MouseEvent<HTMLDivElement>) => {
    const dragged = Math.hypot(event.clientX - pressed.current.x, event.clientY - pressed.current.y) > DRAGGED;
    if (dragged || event.detail > 1 || (event.target as Element).closest('button')) return;
    const id = under(event);
    if (id === null) {
      if (selected.size > 0) onSelect(null);
    } else if (!selected.has(id)) choose(id);
  };

  const state = (id: string) => ({ 'aria-pressed': selected.has(id), 'aria-disabled': !people.has(id) && !selected.has(id) });
  return (
    <>
      <div ref={stage} className="c-world-map__stage" role="group" tabIndex={0} aria-label={t('mapHelp')} data-ready={ready || undefined}
        onPointerDown={(event) => { pressed.current = { x: event.clientX, y: event.clientY }; }}
        onPointerMove={(event) => { if (event.buttons === 0) point(namedBy(event.target as Element) ?? under(event)); }}
        onPointerLeave={() => { point(null); }}
        onFocus={({ target }) => { if (target.matches(':focus-visible')) point(namedBy(target)); }}
        onBlur={() => { point(null); }}
        onClick={chooseUnder}>
        <div className="c-world-map__scrim" data-shown={(size === 'full' && location !== undefined) || undefined} aria-hidden="true" />
        <DistanceLines place={size === 'full' ? place : undefined} />
        {LANDS.map(({ id, name }) => (
          <button key={id} type="button" className="c-world-map__land" data-land={id} {...state(id)} onClick={() => choose(id)}>
            <strong>{name}</strong>
          </button>
        ))}
        {PLACES.map(({ id, name, at }) => (
          <button key={id} type="button" className="c-world-map__mark" data-mark={id} data-people={people.get(id) ?? 0} {...state(id)} data-unrecorded={at === null || undefined} onClick={() => choose(id)}>
            <span data-name>{name}</span>
          </button>
        ))}
        {ready ? null : <p role="status" className="c-world-map__opening">{t('opening')}</p>}
      </div>

      <div className="c-world-map__tools c-world-map__tools--window" data-overlay="tools">
        {size === 'mini' && selected.size > 0 ? (
          <button type="button" aria-label={t('resetMap')} title={t('resetMap')} onClick={deselect}><RotateCcw aria-hidden="true" /></button>
        ) : null}
        {size === 'mini' ? (
          <button type="button" aria-label={t('expand')} title={t('expand')} onClick={() => onSizeChange('full')}><Maximize2 aria-hidden="true" /></button>
        ) : (
          <button type="button" className="c-world-map__shrink" aria-label={t('shrink')} title={t('shrink')} onClick={() => onSizeChange('mini')}><Minimize2 aria-hidden="true" /></button>
        )}
        <button type="button" aria-label={t('fold')} title={t('fold')} onClick={() => onSizeChange('folded')}><X aria-hidden="true" /></button>
      </div>
      <div className="c-world-map__tools c-world-map__tools--view" data-overlay="tools">
        <button type="button" className="c-world-map__ascend" aria-label={t('ascend')} title={t('ascend')} onClick={() => scene.current?.ascend()}><ChevronsUp aria-hidden="true" /></button>
        <button type="button" className="c-world-map__descend" aria-label={t('descend')} title={t('descend')} onClick={() => scene.current?.visit(null)}><ChevronsDown aria-hidden="true" /></button>
        <hr />
        <button type="button" aria-label={t('zoomIn')} title={t('zoomIn')} onClick={() => scene.current?.zoom(ZOOM_STEP)}><Plus aria-hidden="true" /></button>
        <input ref={range} type="range" className="c-world-map__range" min="0" max="100" step="0.5" defaultValue="0" aria-label={t('zoom')} onInput={(event) => scene.current?.approach(event.currentTarget.valueAsNumber / 100)} />
        <button type="button" aria-label={t('zoomOut')} title={t('zoomOut')} onClick={() => scene.current?.zoom(1 / ZOOM_STEP)}><Minus aria-hidden="true" /></button>
      </div>

      {location ? (
        <Tale key={location.id} location={location} resultCount={resultCount} residents={residentsOf(location.id)} onDone={() => onSizeChange('folded')} onDeselect={deselect} />
      ) : null}
    </>
  );
}
