import type { ReactNode } from 'react';

export interface StatePanelProps {
  className?: string;
  icon?: ReactNode;
  eyebrow?: string;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  details?: ReactNode;
}

export function StatePanel({
  className = '',
  icon,
  eyebrow,
  title,
  description,
  action,
  details,
}: StatePanelProps) {
  return (
    <section className={`c-empty c-empty--full${icon ? ' c-empty--illustrated' : ''} ${className}`}>
      {icon ? <div className="c-empty__illustration" aria-hidden="true">{icon}</div> : null}
      {eyebrow ? <p className="c-section-label">{eyebrow}</p> : null}
      <h1 className="c-empty__title">{title}</h1>
      <p className="c-empty__description">{description}</p>
      {action ? <div className="c-empty__action">{action}</div> : null}
      {details ? <div className="c-empty__details">{details}</div> : null}
    </section>
  );
}
