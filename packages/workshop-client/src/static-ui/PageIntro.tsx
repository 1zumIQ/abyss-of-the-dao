import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: string;
  title: ReactNode;
  description: ReactNode;
  actions?: ReactNode;
  /** Landing pages hide repeated mobile headings because the top bar supplies the h1. Desktop presentation is unchanged. */
  landing?: boolean;
  /** Hides the whole header on mobile when the top bar carries its title and actions. */
  mobileHidden?: boolean;
  /** Compact header reduces vertical spacing for dense directory pages. */
  compact?: boolean;
}

export function PageIntro({
  eyebrow,
  title,
  description,
  actions,
  landing = false,
  mobileHidden = false,
  compact = false,
}: PageIntroProps) {
  const className = [
    'c-page-head',
    landing ? 'c-page-head--landing' : '',
    mobileHidden ? 'c-page-head--mobile-hidden' : '',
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

/** Route loading placeholder with the same geometry as PageIntro. */
export function PageIntroSkeleton({
  actions,
  mobileHidden = false,
}: Readonly<{ actions?: ReactNode; mobileHidden?: boolean }>) {
  return (
    <header
      className={mobileHidden ? 'c-page-head c-page-head--mobile-hidden' : 'c-page-head'}
      aria-hidden="true"
    >
      <div className="c-page-head__copy">
        <span className="c-skeleton c-page-head__title-skeleton" />
        <span className="c-skeleton c-page-head__description-skeleton" />
      </div>
      {actions ? <div className="c-page-head__actions">{actions}</div> : null}
    </header>
  );
}
