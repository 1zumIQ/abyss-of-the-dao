import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { ENCOUNTER_IDS, type EncounterId } from '../art/encounters';
import { numeral } from './counting';
import { readFinds, showNames, useFinds } from './finds';
import { descriptions, messages } from './messages';
import { HOURS, LINES, seatOf, sizeOf, SKY, starsOf } from './sky';
import './star-chart.css';

/** The chart is there for so long before it tells the star that it was opened for, and takes so long to go. */
const [TELLS_MS, LEAVES_MS] = [420, 200];
/** How far from a star, in units of the chart, a finger still means it. */
const FINGER = 80;

/** A place on the chart, from its north-west corner. */
const placed = (east: number, south: number): CSSProperties => ({ left: `${(east + 500) / 10}%`, top: `${(south + 500) / 10}%` });
// Star positions and label offsets stay fixed as the reader moves from one tale to another.
const QUARTERS = SKY.map((region, index) => ({
  quarter: region.quarter,
  style: placed(...region.at),
  stars: starsOf(region).map(([id, east, south, side, magnitude, aside = 0]) => ({
    id, east, south, side,
    style: { ...placed(east, south), animationDelay: `${160 + index * 70}ms`, '--size': `${sizeOf(magnitude).toFixed(3)}rem`, '--aside': `${aside / 10}cqi` },
  })),
}));
const STARS = QUARTERS.flatMap(({ stars }) => stars);

/**
 * The index of the hidden scenes, as an old star chart: every encounter is a star of a real constellation, a ring until it is found, and two neighbours that are found
 * are joined. It shows no picture of any scene, and of one that is not found it tells only its name and where it lies.
 */
export function StarChart({ first, onClose }: Readonly<{
  /** The encounter that it is opened for. */
  first: EncounterId | null;
  /** It has gone, for the map or for one encounter on that. */
  onClose: (to: EncounterId | null) => void;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const { found, fresh, names } = useFinds();
  const chart = useRef<HTMLDivElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<EncounterId | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [tells, leaves] = [useTimerSlot(), useTimerSlot()];
  const after = (milliseconds: number) => (prefersReducedMotion() ? 0 : milliseconds);
  const met = new Set(found);

  const close = (to: EncounterId | null) => {
    if (leaving) return;
    tells.clear();
    setLeaving(true);
    leaves.arm(after(LEAVES_MS), () => {
      readFinds();
      onClose(to);
    });
  };
  const choose = (id: EncounterId) => {
    tells.clear();
    setChosen(id === chosen ? null : id);
  };
  /** Where a star is too small for a finger, the sky takes the touch for the nearest one. */
  const touch = ({ currentTarget, clientX, clientY }: MouseEvent) => {
    const { left, top, width, height } = currentTarget.getBoundingClientRect();
    const [x, y] = [(clientX - left) / width * 1000 - 500, (clientY - top) / height * 1000 - 500];
    let nearest: EncounterId | null = null;
    let distance = FINGER * FINGER;
    for (const { id, east, south } of STARS) {
      const squared = (east - x) ** 2 + (south - y) ** 2;
      if (squared < distance) {
        nearest = id;
        distance = squared;
      }
    }
    if (nearest !== null) choose(nearest);
    else setChosen(null);
  };
  const onEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    // The map and the page would each close something of their own.
    event.stopPropagation();
    if (chosen === null) close(null);
    else setChosen(null);
  });

  useEffect(() => {
    const element = chart.current;
    const escape = (event: KeyboardEvent) => { onEscape(event); };
    element?.addEventListener('keydown', escape);
    element?.focus({ preventScroll: true });
    if (first !== null) tells.arm(after(TELLS_MS), () => { setChosen(first); });
    return () => {
      tells.clear();
      element?.removeEventListener('keydown', escape);
    };
  }, []);
  useLayoutEffect(() => {
    // What had the focus may be gone with what was told, and Escape would not be heard here any more.
    if (!chart.current?.contains(document.activeElement)) chart.current?.focus({ preventScroll: true });
    // Observe the available space on selection and when a rotation or a font changes it.
    const target = selected.current;
    if (!target || !scroll.current) return;
    const observer = new ResizeObserver(() => target.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    observer.observe(scroll.current);
    return () => { observer.disconnect(); };
  }, [chosen, names]);

  const nameOf = (id: EncounterId) => descriptions[id][locale].name;
  /** What a button for an encounter says, both on the sky and in the list. */
  const button = (id: EncounterId, inList: boolean) => ({
    ref: chosen === id && names === inList ? selected : null,
    type: 'button', 'aria-label': met.has(id) ? nameOf(id) : t('unmetStar', { p0: nameOf(id) }), 'aria-pressed': id === chosen, 'data-met': met.has(id), 'data-fresh': fresh.has(id),
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      // Safari gives a button that is clicked no focus, and without it Escape would not be heard here.
      event.currentTarget.focus({ preventScroll: true });
      choose(id);
    },
  } as const);
  const tally = (stars: typeof STARS) => <small>{stars.filter(({ id }) => met.has(id)).length}/{stars.length}</small>;
  const told = chosen === null ? undefined : descriptions[chosen][locale];
  const title = told?.name ?? t('encounters');
  const isMet = chosen !== null && met.has(chosen);
  return (
    <div ref={chart} className="c-star-chart" role="dialog" aria-modal="true" aria-label={t('encounters')} data-overlay="chart" tabIndex={-1} data-names={names} data-leaving={leaving || undefined}
      style={{ '--leaves': `${LEAVES_MS}ms` } as CSSProperties}>
      <div ref={scroll} className="c-star-chart__scroll" onBlur={({ relatedTarget }) => {
        // A layout change can hide the focused button after the resize observer has run.
        if (relatedTarget === null) chart.current?.focus({ preventScroll: true });
      }}>
        <div className="c-star-chart__sky" onClick={touch}>
          <svg className="c-star-chart__rim" viewBox="-500 -500 1000 1000" aria-hidden="true">
            <circle r="496" strokeOpacity="0.55" strokeWidth="1.5" /><circle r="486" pathLength="720" strokeDasharray="0.35 1.65" strokeWidth="9" strokeOpacity="0.4" /><circle r="479" strokeOpacity="0.3" />
            <path d={HOURS} strokeOpacity="0.075" />
          </svg>
          <svg className="c-star-chart__lines" viewBox="-500 -500 1000 1000" aria-hidden="true">
            <circle r="160" strokeOpacity="0.1" /><circle r="320" strokeOpacity="0.1" />
            {LINES.map(({ from, to, ...line }) => <line key={`${from}-${to}`} {...line} data-lit={met.has(from) && met.has(to)} />)}
          </svg>
          <p className="c-star-chart__count"><strong>{numeral(locale, found.length)}</strong><em>{t('count', { p0: numeral(locale, ENCOUNTER_IDS.length) })}</em></p>
          {QUARTERS.map(({ quarter, style, stars }) => [
            <p key={quarter} className="c-star-chart__land" style={style}><strong>{t(quarter)}</strong>{tally(stars)}</p>,
            ...stars.map(({ id, east, side, style: position }) => (
              // Hidden, a name on the eastern half opens inwards, where even a long one has room.
              <div key={id} className="c-star-chart__star" data-side={!names && east > 60 ? 'l' : side} style={position}>
                <button {...button(id, false)} className="c-star-chart__name"><i /><b>{nameOf(id).replace(/^(?:The|A) /u, '')}</b></button>
              </div>
            )),
          ])}
        </div>
        {/* Without room for names on the chart they stand here, by quarter. */}
        {names ? (
          <ul className="c-star-chart__list">
            {QUARTERS.map(({ quarter, stars }) => (
              <li key={quarter}>
                <h3>{t(quarter)}{tally(stars)}</h3>
                <div>{stars.map(({ id }) => <button key={id} {...button(id, true)}>{nameOf(id)}</button>)}</div>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="c-star-chart__told" aria-live="polite">
        <article key={chosen} className="c-star-chart__tale" style={{ '--letters': title.length } as CSSProperties} data-index={chosen === null || undefined}>
          {chosen === null ? null : <p className="c-star-chart__seat">{isMet ? told?.place : t(seatOf(chosen))}</p>}
          <h2>{title}</h2>
          {told && (
            <>
              <p className="c-star-chart__summary">{isMet ? told.summary : t('unmet')}</p>
              <p className="c-star-chart__hint" data-met={isMet}>{told.hint}</p>
            </>
          )}
          {isMet ? <button type="button" className="c-star-chart__go" onClick={() => { close(chosen); }}><span>{t('go')}</span><ArrowRight aria-hidden="true" /></button> : null}
        </article>
      </div>
      <div className="c-star-chart__header">
        <div className="c-star-chart__top" aria-hidden="true">{t('encounters')}</div>
        <div className="c-star-chart__actions">
          <button type="button" className="c-star-chart__switch" role="switch" aria-checked={names} onClick={() => { showNames(!names); }}><span>{t('names')}</span><i aria-hidden="true" /></button>
          <div className="c-world-map__tools c-world-map__tools--window c-star-chart__shut"><button type="button" aria-label={t('close')} title={t('close')} onClick={() => { close(null); }}><X aria-hidden="true" /></button></div>
        </div>
      </div>
    </div>
  );
}
