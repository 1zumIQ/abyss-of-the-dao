/** Where a run of drawings begins on its sheet, and how many there are. */
export type Run = Readonly<{ from: number; count: number }>;
/** Runs lie one after the other in the order in which they are listed. */
export function following<Name extends string>(counts: Readonly<Record<Name, number>>) {
  let from = 0;
  return Object.fromEntries(Object.entries<number>(counts).map(([name, count]) => {
    const run: Run = { from, count };
    from += count;
    return [name, run];
  })) as Readonly<Record<Name, Run>>;
}
