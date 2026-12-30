import type { ReactNode } from 'react';

/** The name and flags of an entry shown inside another entry's preview. */
export function EntryHeading({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <div className="c-review-subsection__head">
      <h3>{name}</h3>
      <div className="c-review-section__badges">{children}</div>
    </div>
  );
}
