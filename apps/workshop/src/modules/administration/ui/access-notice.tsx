import styles from './administration.module.css';

export function AdministrationAccessNotice() {
  return (
    <div className={styles.cAdministrationPage}>
      <section className={`${styles.cAdministrationPanel} ${styles.cAdministrationStack}`}>
        <p className={styles.cAdministrationEyebrow}>Workshop Administration</p>
        <h1 className={styles.cAdministrationAccessTitle}>登录后继续管理</h1>
        <p className={styles.cAdministrationMuted}>
          管理区使用与 Wiki 相同的 Discord 主会话，并在每次读取和写入时重新校验当前管理员权限。
        </p>
        <a
          className={styles.cAdministrationTextLink}
          href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=/workshop/admin/publishers"
        >
          使用 Discord 登录
        </a>
      </section>
    </div>
  );
}
