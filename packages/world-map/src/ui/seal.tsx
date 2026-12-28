import type { Stay } from './life/stay';

/** The edge of the stone, worn as a seal gets that has been pressed for years, and the hairline that has run through it as the rift runs through the wall. */
const STONE = 'M5.3 6 12 5.2l8.4.5 7.7-.7 6.5.9.6 7.2-.5 8 .6 7.4-1 6.5-7.8.4-7.6-.6-7.4.5-6.2-.9-.5-7.4.5-7.4-.4-7.5Z';
const RIFT = 'M14.6 37.5 16.4 31.2 18.1 27.9 18.6 23.1 21.2 18.4 21.7 13.2 24.4 8.6 25.6 2.5';
/** What lies to either side of that line, a little apart. */
const SIDES = ['M-6-6H25.1L23.9 8.3 21.2 12.9 20.7 18.1 18.1 22.8 17.6 27.6 15.9 30.9 14.1 37.5V46H-6Z', 'M46-6V46H15.1V37.7L16.9 31.5 18.6 28.2 19.1 23.4 21.7 18.7 22.2 13.5 24.9 8.9 26.1-6Z'] as const;

/** The seal over the button that closes the map. A try to leave lights the hairline, and in the end the stone falls apart along it. */
export function Seal({ stay, tries }: Readonly<{ stay: Stay; tries: number }>) {
  return (
    <svg className="c-world-map__seal" viewBox="0 0 40 40" aria-hidden="true" data-broken={stay === 'free' || undefined}>
      <defs>{SIDES.map((side, index) => <clipPath key={side} id={`c-world-map-seal-${index}`}><path d={side} /></clipPath>)}</defs>
      {SIDES.map((side, index) => (
        <g key={side} className="c-world-map__seal-half" clipPath={`url(#c-world-map-seal-${index})`}>
          <path className="c-world-map__seal-stone" d={STONE} />
          <path className="c-world-map__seal-cut" d="M8.6 9.1H31.2V31.3H8.9ZM14.4 14.6 25.5 25.4M25.6 14.5 14.5 25.6" />
        </g>
      ))}
      {tries > 0 ? <path key={tries} className="c-world-map__seal-light" d={RIFT} pathLength="1" /> : null}
    </svg>
  );
}
