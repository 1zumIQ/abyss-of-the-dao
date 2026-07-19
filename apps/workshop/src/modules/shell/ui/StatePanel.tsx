import type { ReactNode } from 'react';

export interface StatePanelProps {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}

export function StatePanel({
  eyebrow,
  title,
  description,
  action,
}: StatePanelProps) {
  return (
    <section className="c-state-panel">
      {eyebrow ? <p className="c-state-panel__eyebrow">{eyebrow}</p> : null}
      <h1>{title}</h1>
      <p>{description}</p>
      {action ? <div className="c-state-panel__action">{action}</div> : null}
    </section>
  );
}
