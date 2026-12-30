import { useEffect, useImperativeHandle, useState, type CSSProperties, type Ref } from 'react';
import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';
import { ENCOUNTER_IDS, type EncounterId } from '../art/encounters';
import { numeral } from './counting';
import { keepFind, useFinds, type Finds } from './finds';
import { descriptions, messages } from './messages';
import { WINDOW, windowOn } from './sky';
import './star-chart.css';

/** A slip stays for so long unless somebody is reading it, and then takes so long to sink. */
const [STAYS_MS, SINKS_MS] = [6000, 320];

/**
 * Tells of a find: its constellation in a round window, in which one star lights up. Only transforms and opacities of plain elements change, and never a
 * part of the SVG, so the browser's compositor moves all of it by itself. A slip tells of one encounter and is made anew for the next.
 */
function Slip({ id, found, yields, onOpen, onGone }: Readonly<{
  id: EncounterId;
  /** Something is about to be seen where it lies. */
  yields: boolean;
  onOpen: () => void;
  onGone: () => void;
}> & Pick<Finds, 'found'>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const [leaving, setLeaving] = useState(false);
  const [stay, sink] = [useTimerSlot(), useTimerSlot()];
  const { stars, path } = windowOn(id);
  const own = stars.find((star) => star.id === id);
  const { name, place } = descriptions[id][locale];

  const leave = () => {
    stay.clear();
    setLeaving(true);
    sink.arm(prefersReducedMotion() ? 0 : SINKS_MS, onGone);
  };
  const wait = () => { if (!leaving) stay.arm(STAYS_MS, leave); };
  const hold = () => { stay.clear(); };
  useEffect(() => {
    if (yields) leave();
    else wait();
    return () => { stay.clear(); };
  }, [yields]);

  return (
    <div className="c-encounter-slip" data-leaving={leaving || undefined} style={{ '--sinks': `${SINKS_MS}ms` } as CSSProperties}>
      <button type="button" className="c-encounter-slip__open" onPointerEnter={hold} onPointerLeave={wait} onFocus={hold} onBlur={wait} onClick={onOpen}>
        <span className="c-encounter-slip__all">
          <span className="c-encounter-slip__bar" />
          <span className="c-encounter-slip__sky">
            <svg viewBox={`0 0 ${WINDOW} ${WINDOW}`} aria-hidden="true">
              <path d={path} />
              {stars.map((star) => <circle key={star.id} cx={star.x} cy={star.y} r={star.radius} data-lit={star !== own && found.includes(star.id)} />)}
            </svg>
            {own ? <span className="c-encounter-slip__star" style={{ left: `${100 * own.x / WINDOW}%`, top: `${100 * own.y / WINDOW}%` }}><span className="c-encounter-slip__wave" /><span className="c-encounter-slip__light" /></span> : null}
          </span>
          <span className="c-encounter-slip__text" style={{ '--letters': name.length } as CSSProperties}>
            <strong>{name}</strong>
            <em>{place} · {t('nth', { p0: numeral(locale, found.indexOf(id) + 1), p1: ENCOUNTER_IDS.length })}</em>
          </span>
        </span>
      </button>
    </div>
  );
}

/** What the map tells the slips. */
export type Herald = Readonly<{
  find(id: EncounterId): void;
  /** Whether a scene has the camera or covers the map. No slip comes up over that, and one that is there makes way. */
  show(is: boolean): void;
}>;

/** Keeps what is found and tells of one find at a time. All of that stays in here: a scene that sets out must not have React go through every button of the map. */
export function Slips({ ref, waiting, charting, onOpen }: Readonly<{
  ref: Ref<Herald>;
  /** On the minimap, where nothing is told. What is found by a scene that goes on there waits for the whole screen. */
  waiting: boolean;
  /** On the open chart a star lights up instead. */
  charting: boolean;
  onOpen: (id: EncounterId) => void;
}>) {
  // Followed for as long as the map is open, so that the page has what was kept even if a later release then writes in another tab.
  const { found } = useFinds();
  const [news, setNews] = useState<readonly EncounterId[]>([]);
  const [told, setTold] = useState<EncounterId | null>(null);
  const [showing, setShowing] = useState(false);
  useImperativeHandle(ref, () => ({
    find(id) { if (keepFind(id)) setNews((before) => [...before, id]); },
    show: setShowing,
  }), []);
  // One that is up as the map shrinks or the chart opens has been told.
  if ((charting || waiting) && told !== null) setTold(null);
  if (charting) {
    if (news.length > 0) setNews([]);
  } else if (told === null && news.length > 0 && !showing && !waiting) {
    setTold(news[0]);
    setNews(news.slice(1));
  }
  if (waiting) return null;
  return (
    <div role="status">
      {told === null ? null : <Slip key={told} id={told} found={found} yields={showing} onOpen={() => { onOpen(told); }} onGone={() => { setTold(null); }} />}
    </div>
  );
}
