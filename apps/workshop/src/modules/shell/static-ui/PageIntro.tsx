import type { ReactNode } from 'react';

export interface PageIntroProps {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
  /**
   * 栏目落地页(标题与移动端顶栏标题相同)。
   * 移动端隐藏重复标题与描述,由顶栏 h1 统一呈现;桌面端不受影响。
   */
  landing?: boolean;
  /** 紧凑页头:减小上下留白,用于列表密度优先的消费侧页面。 */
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
