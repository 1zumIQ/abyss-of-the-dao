import type { ReactNode } from 'react';

export function ModalSummaryHead({
  badge,
  children,
  title,
}: Readonly<{
  badge: string;
  children?: ReactNode;
  title: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{badge}</span>
      <h1 className="c-workshop-modal__title">{title}</h1>
      {children}
    </header>
  );
}
