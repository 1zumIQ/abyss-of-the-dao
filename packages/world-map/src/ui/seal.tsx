import type { Stay } from './life/stay';

/** The edge of the stone, worn as a seal gets that has been pressed for years. */
const STONE = 'M7.2 4.9C12 4.2 15.8 5.3 20.2 4.9 25 4.5 28.6 4.3 33 4.9 34.9 5.1 35.5 6 35.4 8 35.5 12.6 34.8 16 35.3 20.4 35.7 25 35.1 28.6 35.3 32.6 35.3 34.6 34.4 35.4 32.4 35.3 27.8 35.6 24 34.9 19.8 35.3 15.2 35.7 11.6 35.1 7.4 35.4 5.4 35.4 4.6 34.6 4.7 32.6 4.4 28 5.1 24.4 4.7 20 4.4 15.4 5.1 11.8 4.8 7.4 4.8 5.6 5.4 5 7.2 4.9Z';
/** 封, "sealed", cut in strokes that are all level or upright, as on the seals of old offices. */
const SIGN = 'M10 12.3H18.4M14.2 9.2V17.3M9.2 17.3H19.2M10 22.4H18.4M14.2 19.6V30.6M9.2 30.6H19.2M22 13.9H31M27.7 9.2V30.8H24.4M23.5 18.7V24';
/** The slit in the wall once more, on the curve along which the stone falls apart. */
const RIFT = 'M13.6 39.4C15.9 31.7 14.9 27.3 17.9 21.8 20.9 16.4 20.6 11.4 26.4.6 23.6 12.8 23.6 18.2 20.6 23.2 17.6 28 18 32.3 13.6 39.4Z';
/** What lies to either side of that line. */
const SIDES = ['M-6-6H28.6L25.8 2C21.4 12.4 22.2 17.2 19.2 22.4 16.2 27.6 17 31.5 14.2 38L11 46H-6Z', 'M46-6V46H11L14.2 38C17 31.5 16.2 27.6 19.2 22.4 22.2 17.2 21.4 12.4 25.8 2L28.6-6Z'] as const;

/** The seal over the button that closes the map. It is whole until the reader is free again. A try to leave lights the line along which it will fall apart then. */
export function Seal({ stay, tries }: Readonly<{ stay: Stay; tries: number }>) {
  const broken = stay === 'free';
  const stone = <><path className="c-world-map__seal-stone" d={STONE} /><path className="c-world-map__seal-cut" d={SIGN} /></>;
  return (
    <svg className="c-world-map__seal" viewBox="0 0 40 40" aria-hidden="true">
      {broken ? <defs>{SIDES.map((side, index) => <clipPath key={side} id={`c-world-map-seal-${index}`}><path d={side} /></clipPath>)}</defs> : null}
      {broken ? SIDES.map((side, index) => <g key={side} className="c-world-map__seal-half" clipPath={`url(#c-world-map-seal-${index})`}>{stone}</g>) : stone}
      {tries > 0 ? <path key={tries} className="c-world-map__seal-light" d={RIFT} /> : null}
    </svg>
  );
}
