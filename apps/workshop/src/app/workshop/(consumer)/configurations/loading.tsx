import styles from './local-preview-workspace.module.css';

export default function ConfigurationLoading() {
  return (
    <div className={`l-container l-stack ${styles.page}`} role="status" aria-label="正在准备配置">
      <div className={styles.viewport} aria-hidden="true">
        <header className={`c-page-head c-page-head--compact c-page-head--mobile-hidden ${styles.pageHead}`}>
          <div className={`c-skeleton ${styles.loadingTitle}`} />
          <div className={`c-skeleton ${styles.loadingActions}`} />
        </header>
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
      <span className="sr-only">正在准备配置</span>
    </div>
  );
}
