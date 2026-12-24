'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronsUp, Globe, List, Minus, Plus, X } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { Input } from '@daoyuan/ui/input';
import { characterLocations, DISTANCES, LANDS, PLACES, UNRECORDED, WANDERER, type Land, type MapCharacter, type Place } from '@daoyuan/world-map/atlas';
import { messages } from './messages';
import { openGraphics } from './render/graphics';
import { createScene, type Scene } from './stage/scene';

export type WorldMapProps = Readonly<{
  characters: readonly MapCharacter[];
  /** Location ids, as the atlas names them. */
  selected: ReadonlySet<string>;
  onSelectedChange: (selected: Set<string>) => void;
  /** Characters every filter together leaves. */
  resultCount: number;
  onDone: () => void;
}>;

const NAMED_RESIDENTS = 12;
const byId = new Map<string, Land | Place>([...LANDS, ...PLACES].map((location) => [location.id, location]));
const placeAt = new Map(PLACES.map(({ id, at }) => [id, at]));
/** Lands with their places, the places no land holds, and each immortal domain by itself. */
const GROUPS: readonly Readonly<{ land: Land | null; places: readonly Place[] }>[] = [
  ...LANDS.filter(({ plane }) => plane === 'xuantian').map((land) => ({ land, places: PLACES.filter((place) => place.land === land.id) })),
  { land: null, places: PLACES.filter((place) => place.land === null) },
  ...LANDS.filter(({ plane }) => plane === 'immortal').map((land) => ({ land, places: [] })),
];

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

export default function WorldMap({ characters, selected, onSelectedChange, resultCount, onDone }: WorldMapProps) {
  const t = useTranslations(messages);
  const stage = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [listed, setListed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!stage.current) return undefined;
    const made = createScene(stage.current, openGraphics, () => setReady(true));
    scene.current = made;
    return () => { made.close(); };
  }, []);

  const residents = useMemo(() => {
    const names = new Map<string, string[]>();
    for (const character of characters) {
      for (const id of characterLocations(character)) names.set(id, [...names.get(id) ?? [], character.name]);
    }
    return names;
  }, [characters]);
  const count = (id: string) => residents.get(id)?.length ?? 0;
  const people = (id: string) => (count(id) === 1 ? t('oneCharacter') : t('characterCount', { p0: count(id) }));
  const nameOf = (id: string) => (id === UNRECORDED ? t('unrecorded') : byId.get(id)?.name ?? id);

  const focused = focus ? byId.get(focus) : undefined;
  const place = focused && 'seat' in focused ? focused : undefined;

  function visit(id: string | null) {
    setFocus(id);
    scene.current?.visit(id);
  }
  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    onSelectedChange(next);
  }

  const wanted = query.trim();
  const matches = (location: Land | Place) => (
    wanted === '' || location.name.includes(wanted) || ('seat' in location && location.seat.includes(wanted)) || (residents.get(location.id) ?? []).some((name) => name.includes(wanted))
  );
  const groups = GROUPS.map(({ land, places }) => {
    const found = places.filter(matches);
    return { land, places: found.length > 0 || !land || !matches(land) ? found : places };
  }).filter(({ land, places }) => places.length > 0 || (land && matches(land)));

  const entry = (id: string, name: string, seat?: string) => (
    <div key={id} className="c-world-map__entry" data-current={focus === id || undefined}>
      <button type="button" disabled={id === UNRECORDED} onClick={() => visit(id)}><strong>{name}</strong>{seat ? <small>{seat}</small> : null}</button>
      <button type="button" className="c-world-map__pick" aria-pressed={selected.has(id)} aria-label={t('filterBy', { p0: name })} disabled={count(id) === 0} onClick={() => toggle(id)}>
        {selected.has(id) ? <Check aria-hidden="true" /> : null}{count(id)}
      </button>
    </div>
  );

  const here = focus ? residents.get(focus) ?? [] : [];
  const notes = place ? [
    place.id === WANDERER ? t('wandering') : place.at === null ? t('noPosition', { p0: place.seat }) : null,
    place.open ? t(place.open === 'latitude' ? 'openLatitude' : 'openLongitude') : null,
    place.height ? t(place.height > 0 ? 'above' : 'below') : null,
  ].filter((note) => note !== null) : focused && 'bearing' in focused ? [t('directionsOnly')] : [];

  return (
    <div className="c-world-map" data-listed={listed || undefined}>
      <div ref={stage} className="c-world-map__stage" role="group" tabIndex={0} aria-label={t('map')} aria-describedby="world-map-help" data-ready={ready || undefined}>
        <p id="world-map-help" className="sr-only">{t('mapHelp')}</p>
        <DistanceLines place={place} />
        {LANDS.map(({ id, name }) => (
          <button key={id} type="button" className="c-world-map__land" data-land={id} data-chosen={selected.has(id) || undefined} aria-label={t('visit', { p0: name, p1: people(id) })} onClick={() => visit(id)}>
            {name}<small>{people(id)}</small>
          </button>
        ))}
        {PLACES.map(({ id, name, seat, at }) => (
          <button key={id} type="button" className="c-world-map__mark" data-mark={id} data-chosen={selected.has(id) || undefined} data-empty={count(id) === 0 || undefined} data-unrecorded={at === null || undefined}
            aria-current={focus === id ? 'true' : undefined} aria-label={t('visit', { p0: name, p1: people(id) })} onClick={() => visit(id)}>
            <span data-name>{name}<small>{seat}</small></span>
          </button>
        ))}
        {ready ? null : <p role="status" className="c-world-map__opening">{t('opening')}</p>}
        <div className="c-world-map__tools" data-tools>
          <Button type="button" variant="outline" size="icon" aria-label={t('zoomIn')} onClick={() => scene.current?.zoom(1.8)}><Plus aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="icon" aria-label={t('zoomOut')} onClick={() => scene.current?.zoom(1 / 1.8)}><Minus aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="icon" aria-label={t('wholeWorld')} title={t('wholeWorld')} onClick={() => visit(null)}><Globe aria-hidden="true" /></Button>
          <Button type="button" variant="outline" size="icon" aria-label={t('ascend')} title={t('ascend')} onClick={() => { setFocus(null); scene.current?.ascend(); }}><ChevronsUp aria-hidden="true" /></Button>
        </div>
      </div>

      <aside className="c-world-map__panel" aria-label={t('index')}>
        {focused ? null : (
          <button type="button" className="c-world-map__handle" aria-expanded={listed} onClick={() => setListed(!listed)}>
            <List aria-hidden="true" />{t(listed ? 'closeIndex' : 'openIndex')}
          </button>
        )}
        {focused ? (
          <article key={focused.id} className="c-world-map__index c-scroll-region">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setFocus(null); setListed(true); }}><ArrowLeft aria-hidden="true" />{t('back')}</Button>
            <h3>{focused.name}</h3>
            {place || ('bearing' in focused && focused.bearing) ? <p className="c-world-map__seat">{place?.seat ?? ('bearing' in focused ? focused.bearing : null)}</p> : null}
            <Button type="button" variant={selected.has(focused.id) ? 'default' : 'outline'} aria-pressed={selected.has(focused.id)} disabled={count(focused.id) === 0} onClick={() => toggle(focused.id)}>
              {t(selected.has(focused.id) ? 'selected' : 'select')} · {people(focused.id)}
            </Button>
            <blockquote>{focused.scene}</blockquote>
            {notes.map((note) => <p key={note} className="c-world-map__note">{note}</p>)}
            {place && DISTANCES.some(({ from }) => from === place.id) ? (
              <section><h4>{t('distances')}</h4><ul>{DISTANCES.filter(({ from }) => from === place.id).map(({ quote }) => <li key={quote}>{quote}</li>)}</ul></section>
            ) : null}
            {here.length > 0 ? (
              <section>
                <h4>{t('residents')}</h4>
                <p>{here.length > NAMED_RESIDENTS ? t('andMore', { p0: here.slice(0, NAMED_RESIDENTS).join('、'), p1: here.length }) : here.join('、')}</p>
              </section>
            ) : null}
          </article>
        ) : null}
        {/* The list stays mounted, so it keeps its place while a reader looks at an entry. */}
        <div className="c-world-map__index c-world-map__list c-scroll-region" hidden={focused !== undefined}>
          <Input type="search" value={query} aria-label={t('search')} placeholder={t('search')} onChange={(event) => setQuery(event.target.value)} />
          {groups.map(({ land, places }) => (
            <section key={land?.id ?? 'wandering'} className={cn(places.length === 0 && 'c-world-map__domain')}>
              {land ? entry(land.id, land.name, land.bearing) : null}
              {places.map(({ id, name, seat, at }) => entry(id, name, at === null && id !== WANDERER ? `${seat} · ${t('unplaced')}` : seat))}
            </section>
          ))}
          {groups.length === 0 ? <p className="c-world-map__note">{t('noMatches')}</p> : null}
          {wanted === '' ? <section>{entry(UNRECORDED, t('unrecorded'))}<p className="c-world-map__note">{t('unrecordedNote')}</p></section> : null}
        </div>
        <footer>
          {selected.size > 0 ? (
            <ul className="c-world-map__chips" aria-label={t('selection')}>
              {[...selected].map((id) => (
                <li key={id}><button type="button" aria-label={t('remove', { p0: nameOf(id) })} onClick={() => toggle(id)}>{nameOf(id)}<X aria-hidden="true" /></button></li>
              ))}
            </ul>
          ) : null}
          <div>
            <Button type="button" variant="ghost" disabled={selected.size === 0} onClick={() => onSelectedChange(new Set())}>{t('clear')}</Button>
            <Button type="button" onClick={onDone}>{t('show', { p0: resultCount })}</Button>
          </div>
        </footer>
      </aside>
    </div>
  );
}
