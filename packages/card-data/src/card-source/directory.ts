/** Retain each separator on the next row so filtering can preserve mixed line endings. */
export function directoryLines(body: string) {
  const lines: string[] = [];
  let start = 0;
  for (const { index } of body.matchAll(/\r\n|[\r\n\u2028\u2029]/gu)) {
    lines.push(body.slice(start, index));
    start = index;
  }
  lines.push(body.slice(start));
  return lines;
}

/** A role and a compound name can both contain a middle dot. Shortlist
 * by the final part, then check the whole name before assigning a row. */
export function directoryLookup(names: Iterable<string>) {
  const suffix = (label: string) => label.slice(label.lastIndexOf('·') + 1).trimStart();
  const candidates = new Map<string, string[]>();
  for (const name of names) {
    const key = suffix(name);
    const bucket = candidates.get(key);
    if (bucket) bucket.push(name);
    else candidates.set(key, [name]);
  }

  // Only the label before the description can own a row.
  return (line: string) => {
    const title = /^[\s\u200b]*-([^:：]+)[:：]/u.exec(line)?.[1];
    if (!title) return;
    const label = title.split(/[(（]/u, 1)[0]!.replace(/^[\s\u200b]+/u, '').trimEnd();
    return candidates.get(suffix(label))?.filter(name => label === name
      || (label.endsWith(name) && label.slice(0, -name.length).trimEnd().endsWith('·')));
  };
}
