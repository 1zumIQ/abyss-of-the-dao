import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  /**
   * 栏目落地页(标题与移动端顶栏标题相同)。
   * 移动端视觉隐藏标题与描述,由顶栏 title/subtitle 统一呈现;桌面端不受影响。
   */
  landing?: boolean;
}

export function PageIntro({
  eyebrow,
  title,
  description,
  actions,
  landing = false,
}: PageIntroProps) {
  return (
    <header className={landing ? 'c-page-head c-page-head--landing' : 'c-page-head'}>
      <div className="c-page-head__copy">
        {eyebrow ? <p className="c-section-label">{eyebrow}</p> : null}
        <h1 className="c-page-head__title">{title}</h1>
        <p className="c-page-head__description">{description}</p>
      </div>
      {actions ? <div className="c-page-head__actions">{actions}</div> : null}
    </header>
  );
}
