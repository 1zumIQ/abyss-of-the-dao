import { runInNewContext } from 'node:vm';

const PIXELS_PER_REM = 16;

/** CSS pixels that an image declares for each viewport where the browser does not take its width from the layout. */
export function declaredWidth(image: Element): (viewport: number) => number {
  const inPixels = (expression: string) => expression
    .replaceAll(/([\d.]+)rem/gu, (_, rem: string) => String(Number(rem) * PIXELS_PER_REM))
    .replaceAll(/([\d.]+)vw/gu, '($1 / 100 * viewport)')
    .replaceAll('calc', '');
  const clauses = (image.getAttribute('sizes') ?? '').replace(/^auto, /u, '').split(/, (?=\(width|[^(),]+$)/u).map((clause) => {
    const [, limit, length = clause] = /^\(width (<=? [\d.]+rem)\) (.+)$/u.exec(clause) ?? [];
    return limit ? `viewport ${inPixels(limit)} ? ${inPixels(length)} : ` : inPixels(length);
  });
  return runInNewContext(`(viewport) => ${clauses.join('')}`, { max: Math.max }) as (viewport: number) => number;
}

/** The number that a stylesheet gives a property, in its first rule for a selector. */
export function styledNumber(stylesheet: string, selector: string, property: string): number {
  const rule = stylesheet.split(selector + ' {')[1]?.split('}')[0];
  return Number.parseFloat(rule?.split(`${property}:`)[1] ?? '');
}
