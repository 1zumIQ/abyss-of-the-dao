/** Only the label before the description can own a row. A role can precede the name. */
export function directoryLabel(line: string) {
  return /^\s*-\s*([^:：]+)[:：]/u.exec(line)?.[1]?.split(/[(（]/u, 1)[0]?.trim();
}

export function matchesDirectoryName(label: string, name: string) {
  return label === name || (label.endsWith(name) && label.slice(0, -name.length).trimEnd().endsWith('·'));
}
