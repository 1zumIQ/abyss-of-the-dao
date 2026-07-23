import type { ReactNode } from 'react';

type ReviewPageProps = Readonly<{
  title: string;
  lead: string;
  children?: ReactNode;
  busy?: boolean;
}>;

export function ReviewPage({ title, lead, children, busy = false }: ReviewPageProps) {
  return (
    <div
      aria-busy={busy || undefined}
      className="l-container c-review-page"
    >
      <header className="c-page-head">
        <div className="c-page-head__copy">
          <h1 className="c-page-head__title">{title}</h1>
          <p className="c-page-head__description">{lead}</p>
        </div>
        <nav className="c-review-context-nav" aria-label="审核工作台导航">
          <a className="c-button c-button--outline c-button--sm" href="/workshop/review">审核队列</a>
          <a
            className="c-button c-button--outline c-button--sm"
            href="/workshop/admin/packages"
            target="_blank"
            rel="noopener noreferrer"
          >
            内容管理
          </a>
          <a className="c-button c-button--outline c-button--sm" href="/workshop/dashboard">创作中心</a>
        </nav>
      </header>
      {children}
    </div>
  );
}
