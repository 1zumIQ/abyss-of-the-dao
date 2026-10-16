import type { ReactNode } from 'react';

export interface StatePanelProps {
  icon?: ReactNode;
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}

export function StatePanel({
  icon,
  eyebrow,
  title,
  description,
  action,
}: StatePanelProps) {
  return (
    <section className={`c-empty c-empty--full${icon ? ' c-empty--illustrated' : ''}`}>
      {icon ? <div className="c-empty__illustration" aria-hidden="true">{icon}</div> : null}
      {eyebrow ? <p className="c-section-label">{eyebrow}</p> : null}
      <h1 className="c-empty__title">{title}</h1>
      <p className="c-empty__description">{description}</p>
      {action ? <div className="c-empty__action">{action}</div> : null}
    </section>
  );
}
