'use client';

import { Suspense, useEffect, useLayoutEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { ArrowRight, ChevronsDown, ChevronsUp, Info, Maximize2, Minimize2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { lazyWithFallback } from '@daoyuan/ui/lazy-with-fallback';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { characterLocations, isPlace, LANDS, LOCATIONS, PLACES, type Land, type MapCharacter, type Place } from '@daoyuan/world-map/atlas';
import type { EncounterId } from './art/encounters';
import { StarChart } from './chart/chart';
import { messages as chartMessages } from './chart/messages';
import { Slips, type Herald } from './chart/slip';
import { isPlaying, type Stay } from './life/stay';
import { messages, sayingsOf } from './messages';
import { Seal } from './seal';
import type { Reports } from './stage/contract';
import { pointOn } from './stage/overlays';
import { createScene, type Scene } from './stage/scene';
import './details/button.css';

const Details = lazyWithFallback(
  () => import('./details/panel'), (module) => module.Panel,
  () => function Unavailable() { return <p role="alert">{useTranslations(messages)('detailsFailed')}</p>; },
);

/** The map is one object that grows from a button, which its page draws, to a minimap to the whole screen. */
export type MapSize = 'folded' | 'mini' | 'full';

/** A character the inscription names, with the way to its page. */
export type Resident = Readonly<{ name: string; href: string; onOpen: () => void; onIntent: () => void }>;

export type WorldMapProps = Readonly<{
  size: Exclude<MapSize, 'folded'>;
  onSizeChange: (size: MapSize) => void;
  /** The map has something to show, so what stood in for it may go. */
  onReady: () => void;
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

/** What one press of a zoom button does. */
const ZOOM_STEP = 1.8;
/** The inscription appears stroke by stroke: its characters, then its residents. */
const strokeDelay = (index: number): CSSProperties => ({ animationDelay: `${120 + index * 110}ms` });
const residentDelay = (index: number): CSSProperties => ({ animationDelay: `${420 + index * 60}ms` });

/** Where a location lies, as the inscription signs it. */
function seatOf(location: Land | Place): string {
  if (!isPlace(location)) return location.bearing ?? MORTAL_WORLD;
  const land = location.land ? LOCATIONS.get(location.land)?.name : undefined;
  return land ? `${land}　${location.seat}` : location.seat;
}

/** The chart of the encounters, on its button. */
function Constellation() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" /><path d="m7.5 14.5 3.5-6 5.5 3" /><circle cx="7.5" cy="14.5" r=".75" /><circle cx="11" cy="8.5" r=".75" /><circle cx="16.5" cy="11.5" r=".75" />
    </svg>
  );
}

/** Full screen, a location is told on the picture itself, as an inscription stands on a painted scroll. */
function Tale({ location, resultCount, residents, sealed, covered, onDone, onDeselect }: Readonly<{
  location: Land | Place;
  residents: readonly Resident[];
  /** Whether the map cannot be closed, not even to show the characters. */
  sealed: boolean;
  covered: boolean;
  onDone: () => void;
  onDeselect: () => void;
}> & Pick<WorldMapProps, 'resultCount'>) {
  const t = useTranslations(messages);
  return (
    <article className="c-world-map__tale" aria-label={location.name} data-overlay="tale" inert={covered}>
      <div className="c-world-map__tale-title" data-length={location.name.length}>
        <h3 aria-label={location.name}>
          {Array.from(location.name).map((character, index) => (
            <span key={index} aria-hidden="true" data-wash={character} style={strokeDelay(index)}><span>{character}</span></span>
          ))}
        </h3>
        <p className="c-world-map__tale-seat">{seatOf(location)}</p>
      </div>
      <div className="c-world-map__tale-body">
        <p className="c-world-map__tale-scene">{location.scene}</p>
        {residents.length > 0 ? (
          <ul className="c-world-map__residents">
            {residents.map(({ name, href, onOpen, onIntent }, index) => (
              <li key={href} style={residentDelay(index)}>
                <DocumentLink className="c-world-map__resident" href={href} aria-label={name} onPointerEnter={onIntent} onFocus={onIntent} onClick={(event) => {
                  if (!isPlainPrimaryClick(event)) return;
                  event.preventDefault();
                  onOpen();
                }}>{name.split('·')[0]}</DocumentLink>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="c-world-map__tale-actions">
          <button type="button" className="c-world-map__show" aria-disabled={sealed} onClick={onDone}><span>{resultCount === 1 ? t('showOne') : t('show', { p0: resultCount })}</span><ArrowRight aria-hidden="true" /></button>
          <button type="button" className="c-world-map__deselect" onClick={onDeselect}>{t('deselect')}</button>
        </div>
      </div>
    </article>
  );
}

/** The open map, small or full screen: it fills the element with `data-size` that holds it. The map draws itself; the page tells what is chosen, and has a button for every location that readers without a pointer come to. */
export default function WorldMap({ size, onSizeChange, onReady, characters, selected, onSelect, resultCount, residentsOf }: WorldMapProps) {
  const t = useTranslations(messages);
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(null);
  const range = useRef<HTMLInputElement>(null);
  /** Whether a finger touched the stage last. */
  const finger = useRef(false);

  /** How the reader stands with the login behind the rift. The map tells, and only until the page has drawn that does it know better than `stay`. */
  const [stay, setStay] = useState<Stay>('free');
  const stayNow = useRef<Stay>('free');
  /** How often they have tried to leave in the meantime. */
  const [tries, setTries] = useState(0);
  const sealed = stay !== 'free';
  /** Whether a seal has just been taken off, which is seen to fall apart. */
  const [broken, setBroken] = useState(false);
  const seal = useRef<HTMLButtonElement>(null);

  const charted = useTranslations(chartMessages);
  const slips = useRef<Herald>(null);
  /** The chart of the encounters while that lies over the map, with the one that it was opened for. */
  const [chart, setChart] = useState<Readonly<{ first: EncounterId | null }> | null>(null);
  const chartButton = useRef<HTMLButtonElement>(null);
  const [details, setDetails] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const info = useRef<HTMLButtonElement>(null);
  const { locale } = useLocale();

  const [chosen = null] = selected;
  const location = chosen === null ? undefined : LOCATIONS.get(chosen);
  const chosenNow = useRef<string | null>(null);

  /** How many live at each location. */
  const people = useMemo(() => {
    const living = new Map<string, number>();
    for (const character of characters) {
      for (const id of characterLocations(character)) living.set(id, (living.get(id) ?? 0) + 1);
    }
    return living;
  }, [characters]);

  /** Choosing the chosen location again lets go of it. One where nobody lives only tells its name, which a touch cannot ask for otherwise. */
  const choose = (id: string) => {
    // A login takes no input. The map sees to that for a pointer, and here a key has come to a button under it.
    if (isPlaying(stayNow.current)) return;
    if (selected.has(id)) onSelect(null);
    else if (people.has(id)) onSelect(id);
    else scene.current?.point(id);
  };
  /** Marks and names choose as their buttons do. The picture does too, but keeps what is chosen; ground that stands for nothing lets go of it. */
  const onPress = useEffectEvent((...[id, bySign]: Parameters<Reports['onPress']>) => {
    if (id === null) {
      scene.current?.point(null);
      if (selected.size > 0) onSelect(null);
    } else if (bySign || !selected.has(id)) choose(id);
  });
  const onSight = useEffectEvent(({ nearness, immortal, away }: Parameters<Reports['onSight']>[0]) => {
    const host = stage.current?.parentElement;
    host?.setAttribute('data-realm', immortal ? 'immortal' : 'mortal');
    host?.toggleAttribute('data-away', away);
    if (range.current) range.current.value = String(nearness * 100);
  });
  const onMapReady = useEffectEvent(() => { onReady(); });
  const onStay = useEffectEvent((next: Stay) => {
    stayNow.current = next;
    // The tools step aside with the first frame of a login, and the stage takes a new size at once.
    stage.current?.parentElement?.setAttribute('data-stay', next);
    setBroken(next === 'free');
    setStay(next);
    if (!isPlaying(next)) {
      setTries(0);
      return;
    }
    if (size === 'mini') onSizeChange('full');
    // It would wait under the chart, whose own way out steps aside for a login.
    setChart(null);
    setDetails(false);
    // The rift had the focus if a key has touched it, and steps aside as well.
    stage.current?.focus({ preventScroll: true });
  });
  /** Every way out of the map. While the login holds the reader it only shows where the way is. */
  const leave = (to: MapSize) => {
    if (stayNow.current === 'free') {
      onSizeChange(to);
      return;
    }
    setTries((before) => before + 1);
    if (isPlaying(stayNow.current) || !stage.current || !seal.current) return;
    const { left, top, width, height } = seal.current.getBoundingClientRect();
    scene.current?.beckon(pointOn(stage.current, left + width / 2, top + height / 2));
  };
  /** The page closes the map on Escape, but does not get to hear of it then. */
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (details || event.key !== 'Escape' || stayNow.current === 'free') return;
    event.stopPropagation();
    leave('folded');
  });

  useEffect(() => {
    if (!stage.current) return undefined;
    const made = createScene(stage.current, {
      onReady: () => {
        stage.current?.setAttribute('data-ready', '');
        onMapReady();
      },
      onPress: (...press) => { onPress(...press); }, onSight: (sight) => { onSight(sight); }, onStay: (next) => { onStay(next); },
      onFind: (id) => { slips.current?.find(id); }, onShowing: (is) => { slips.current?.show(is); },
    });
    scene.current = made;
    const host = stage.current.parentElement;
    const escape = (event: KeyboardEvent) => { onEscape(event); };
    host?.addEventListener('keydown', escape);
    return () => {
      host?.removeEventListener('keydown', escape);
      host?.removeAttribute('data-stay');
      made.close();
    };
  }, []);

  useEffect(() => { scene.current?.say(sayingsOf(locale)); }, [locale]);

  useEffect(() => { scene.current?.heed({ people, chosen: selected }); }, [people, selected]);
  useEffect(() => {
    const before = chosenNow.current;
    chosenNow.current = chosen;
    if (chosen !== null) scene.current?.visit(chosen);
    else if (before !== null) scene.current?.release();
  }, [chosen]);
  useEffect(() => {
    scene.current?.arrange();
    stage.current?.focus({ preventScroll: true });
  }, [size]);

  /** The map cannot be reached under the chart. Once that is gone the reader is back where they opened it. */
  const charting = chart !== null;
  const wasCharting = useRef(charting);
  useEffect(() => {
    if (wasCharting.current !== charting) scene.current?.arrange();
    if (wasCharting.current && !charting) (chartButton.current ?? stage.current)?.focus({ preventScroll: true });
    wasCharting.current = charting;
  }, [charting]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    const current = scene.current;
    current?.arrange();
    return () => {
      element.close();
      current?.arrange();
    };
  }, [details]);

  const closeDetails = () => {
    dialog.current?.close();
    setDetails(false);
    info.current?.focus({ preventScroll: true });
  };

  const deselect = () => {
    onSelect(null);
    stage.current?.focus({ preventScroll: true });
  };
  /** The location that a button stands for. */
  const namedBy = (target: EventTarget) => {
    const { mark, land } = (target as Element).closest<HTMLElement>('[data-mark], [data-land]')?.dataset ?? {};
    return mark ?? land ?? null;
  };
  /** A hand dragging the map can stir the sand. Only a free pointer points at names. */
  const follow = ({ clientX, clientY, pointerType, buttons, currentTarget, isPrimary }: PointerEvent) => {
    finger.current = pointerType === 'touch';
    const held = buttons === 1 && isPrimary;
    const here = held || (!finger.current && buttons === 0);
    scene.current?.hover(here ? pointOn(currentTarget, clientX, clientY) : null, held || finger.current);
  };
  const click = (event: MouseEvent) => {
    const id = namedBy(event.target);
    // A key presses the button itself; a pointer presses what the map shows under it.
    if (event.detail === 0 && id !== null) choose(id);
    else if (event.detail === 0 && (event.target as Element).closest('[data-rift]')) scene.current?.touch();
    else if (id === null || event.detail <= 1) scene.current?.press(pointOn(event.currentTarget, event.clientX, event.clientY), finger.current, event.detail);
  };

  /** What a button is called and how it answers that would close the map. */
  const exit = (label: string) => {
    const name = sealed ? t('sealed', { p0: label }) : label;
    return { 'aria-label': name, title: name, 'aria-disabled': sealed || undefined };
  };
  const state = (id: string) => ({ 'aria-pressed': selected.has(id), 'aria-disabled': !people.has(id) && !selected.has(id) });
  return (
    <>
      <div ref={stage} className="c-world-map__stage" role="group" tabIndex={0} aria-label={t('mapHelp')} inert={charting}
        onPointerDown={follow}
        onPointerMove={follow}
        onPointerUp={follow}
        onPointerCancel={() => { scene.current?.hover(null); }}
        onPointerLeave={() => { scene.current?.point(null); }}
        onFocus={({ target }) => { if (target.matches(':focus-visible')) scene.current?.point(namedBy(target)); }}
        onBlur={() => { scene.current?.point(null); }}
        onClick={click}>
        {LANDS.map(({ id, name }) => <button key={id} type="button" className="c-world-map__land" data-land={id} {...state(id)}>{name}</button>)}
        {PLACES.map(({ id, name }) => <button key={id} type="button" className="c-world-map__mark" data-mark={id} {...state(id)}><span data-name>{name}</span></button>)}
        <button type="button" className="c-world-map__rift" data-rift="" data-away="" aria-label={t('rift')} />
      </div>

      <div className="c-world-map__tools c-world-map__tools--window" data-overlay="tools" inert={charting}>
        {size === 'full' ? (
          <button ref={chartButton} type="button" aria-label={charted('encounters')} title={charted('encounters')} aria-haspopup="dialog" onClick={() => { setChart({ first: null }); }}><Constellation /></button>
        ) : null}
        {size === 'mini' && selected.size > 0 ? (
          <button type="button" aria-label={t('resetMap')} title={t('resetMap')} onClick={deselect}><RotateCcw aria-hidden="true" /></button>
        ) : null}
        {size === 'mini' ? (
          <button type="button" aria-label={t('expand')} title={t('expand')} onClick={() => onSizeChange('full')}><Maximize2 aria-hidden="true" /></button>
        ) : (
          <button type="button" className="c-world-map__shrink" {...exit(t('shrink'))} onClick={() => leave('mini')}><Minimize2 aria-hidden="true" /></button>
        )}
        <button ref={seal} type="button" className="c-world-map__fold" {...exit(t('fold'))} onClick={() => leave('folded')}><X aria-hidden="true" />{sealed || broken ? <Seal stay={stay} tries={tries} /> : null}</button>
      </div>
      <div className="c-world-map__tools c-world-map__tools--view" data-overlay="tools" inert={charting}>
        <button type="button" className="c-world-map__ascend" aria-label={t('ascend')} title={t('ascend')} onClick={() => scene.current?.ascend()}><ChevronsUp aria-hidden="true" /></button>
        <button type="button" className="c-world-map__descend" aria-label={t('descend')} title={t('descend')} onClick={() => scene.current?.visit(null)}><ChevronsDown aria-hidden="true" /></button>
        <hr />
        <button type="button" aria-label={t('zoomIn')} title={t('zoomIn')} onClick={() => scene.current?.zoom(ZOOM_STEP)}><Plus aria-hidden="true" /></button>
        <input ref={range} type="range" className="c-world-map__range" min="0" max="100" step="0.5" defaultValue="0" aria-label={t('zoom')} onInput={(event) => scene.current?.approach(event.currentTarget.valueAsNumber / 100)} />
        <button type="button" aria-label={t('zoomOut')} title={t('zoomOut')} onClick={() => scene.current?.zoom(1 / ZOOM_STEP)}><Minus aria-hidden="true" /></button>
      </div>

      {size === 'full' ? (
        <div className="c-world-map__tools c-world-map__tools--details" data-overlay="tools" inert={charting}>
          <button ref={info} type="button" aria-label={t('details')} title={t('details')} aria-expanded={details} onClick={() => { setDetails(true); }}><Info aria-hidden="true" /></button>
        </div>
      ) : null}
      {details ? (
        <dialog ref={dialog} className="c-map-details" data-overlay="details" aria-label={t('details')}
          onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
          onCancel={(event) => { event.preventDefault(); closeDetails(); }}
          onClick={(event) => { if (event.target === event.currentTarget) closeDetails(); }}>
          <div className="c-map-details__sheet">
            <header><h2>{t('details')}</h2><button type="button" aria-label={t('closeDetails')} onClick={closeDetails}><X aria-hidden="true" /></button></header>
            <Suspense fallback={<p role="status">{t('detailsLoading')}</p>}>
              <Details scene={scene} />
            </Suspense>
          </div>
        </dialog>
      ) : null}

      {location ? (
        <Tale key={location.id} location={location} resultCount={resultCount} residents={residentsOf(location.id)} sealed={sealed} covered={charting} onDone={() => leave('folded')} onDeselect={deselect} />
      ) : null}

      {/* The minimap is to find the way by: nothing is found on it, and it has no chart. */}
      <Slips ref={slips} waiting={size === 'mini' || details} charting={charting} onOpen={(first) => { setChart({ first }); }} />
      {chart ? (
        <StarChart first={chart.first} onClose={(to) => {
          setChart(null);
          if (to !== null) scene.current?.seek(to);
        }} />
      ) : null}
    </>
  );
}
