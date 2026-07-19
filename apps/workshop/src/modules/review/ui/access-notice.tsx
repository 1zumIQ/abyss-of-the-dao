import styles from './review.module.css';

type ReviewAccessNoticeProps = Readonly<{
  kind: 'authentication' | 'forbidden';
}>;

export function ReviewAccessNotice({ kind }: ReviewAccessNoticeProps) {
  return (
    <div className={styles.cReviewPage}>
      <section className={`${styles.cReviewPanel} ${styles.cReviewStack}`}>
        <p className={styles.cReviewEyebrow}>Workshop Review</p>
        <h1 className={styles.cReviewTitle}>
          {kind === 'authentication' ? '登录后继续审核' : '当前账号没有审核权限'}
        </h1>
        <p className={styles.cReviewLead}>
          {kind === 'authentication'
            ? '审核工作台使用与 Wiki 相同的 Discord 主会话，并在每次读取与操作时重新校验权限。'
            : '社区 MOD 需要 moderator 或 admin；官方 DLC 仅限当前有效的 admin。'}
        </p>
        {kind === 'authentication' ? (
          <a
            className={styles.cReviewLink}
            href="/api/auth/discord/start?surface=prompt&mode=redirect&returnTo=/workshop/review"
          >
            使用 Discord 登录
          </a>
        ) : (
          <a className={styles.cReviewLink} href="/workshop">返回 Workshop</a>
        )}
      </section>
    </div>
  );
}
