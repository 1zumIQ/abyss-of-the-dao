'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';
import styles from './local-preview-workspace.module.css';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

export default function ConfigurationLoading() {
  const translateCopy = useTranslations(messages);
  return (
    <div className={`l-container l-stack ${styles.page}`} role="status" aria-label={translateCopy("preparingConfiguration")}>
      <AppEntranceHold />
      <div className={styles.viewport} aria-hidden="true">
        <div className={styles.masthead}>
          <header className={`c-page-head c-page-head--compact c-page-head--mobile-hidden ${styles.pageHead}`}>
            <span className={`c-skeleton ${styles.pageIcon}`} />
            <div className={`c-page-head__copy ${styles.pageHeadCopy}`}>
              <div className={`c-skeleton ${styles.loadingTitle}`} />
            </div>
            <div className={`c-page-head__actions ${styles.pageActions}`}>
              <div className={`c-skeleton ${styles.loadingActions}`} />
            </div>
          </header>
        </div>
        <div className={styles.workspace}>
          <div className={styles.projections}>
            <div className={styles.mainColumn}>
              <div className={`c-skeleton ${styles.loadingPanel}`} />
            </div>
            <div className={styles.inspectorColumn}>
              <div className={`c-skeleton ${styles.loadingPanel}`} />
            </div>
          </div>
        </div>
      </div>
      <span className="sr-only">{translateCopy('preparingConfiguration')}</span>
    </div>
  );
}
