import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}

export function PageIntro({
  eyebrow,
  title,
  description,
  actions,
}: PageIntroProps) {
  return (
    <header className="c-page-intro">
      <div className="c-page-intro__copy">
        {eyebrow ? <p className="c-page-intro__eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions ? <div className="c-page-intro__actions">{actions}</div> : null}
    </header>
  );
}
