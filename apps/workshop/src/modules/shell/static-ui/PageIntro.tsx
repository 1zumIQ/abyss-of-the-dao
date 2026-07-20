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
    <header className="c-page-head">
      <div className="c-page-head__copy">
        {eyebrow ? <p className="c-section-label">{eyebrow}</p> : null}
        <h1 className="c-page-head__title">{title}</h1>
        <p className="c-page-head__description">{description}</p>
      </div>
      {actions ? <div className="c-page-head__actions">{actions}</div> : null}
    </header>
  );
}
