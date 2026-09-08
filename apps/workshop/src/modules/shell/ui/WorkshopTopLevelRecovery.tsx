'use client';

import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';
import styles from './workshop-top-level-recovery.module.css';

export function WorkshopTopLevelRecovery({
  returnTo,
  className,
}: Readonly<{ returnTo: string; className?: string }>) {
  const { facade } = useWorkshopBrowserAuth();
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const href = typeof window === 'undefined'
    ? safeReturnTo
    : new URL(safeReturnTo, window.location.origin).href;

  return (
    <div className={styles.recovery}>
      <a
        className={className}
        href={safeReturnTo}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          if (facade.openTopLevelWorkshop(safeReturnTo)) event.preventDefault();
        }}
      >
        在浏览器中继续使用 Workshop
      </a>
      <p className={styles.help}>
        浏览器中的登录不会同步到当前酒馆。若未能打开，请复制下方地址到浏览器。
      </p>
      <input
        aria-label="Workshop 页面地址"
        className="c-input"
        readOnly
        value={href}
        onFocus={(event) => event.currentTarget.select()}
      />
    </div>
  );
}
