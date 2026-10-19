import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  /** Landing pages hide repeated mobile headings because the top bar supplies the h1. Desktop presentation is unchanged. */
  landing?: boolean;
  /** Compact header reduces vertical spacing for dense directory pages. */
  compact?: boolean;
}

export function PageIntro({
  eyebrow,
  title,
  description,
  actions,
  landing = false,
  compact = false,
}: PageIntroProps) {
  const className = [
    'c-page-head',
    landing ? 'c-page-head--landing' : '',
    compact ? 'c-page-head--compact' : '',
  ].filter(Boolean).join(' ');

  return (
    <header className={className}>
      <div className="c-page-head__copy">
        {eyebrow ? <p className="c-section-label">{eyebrow}</p> : null}
        <h1 className="c-page-head__title">{title}</h1>
        <p className="c-page-head__description">{description}</p>
      </div>
      {actions ? <div className="c-page-head__actions">{actions}</div> : null}
    </header>
  );
}
