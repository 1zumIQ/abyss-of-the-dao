export function WorkshopFooter() {
  return (
    <footer className="c-workshop-footer">
      <div className="c-workshop-footer__inner">
        <div>
          <strong>道渊创意工坊</strong>
          <p>浏览、发布和管理《道渊》的官方 DLC 与社区 MOD。</p>
        </div>
        <nav aria-label="页脚导航">
          <a href="/">《道渊》Wiki</a>
          <a href="/workshop/api/registry/dymod-keys">签名公钥</a>
        </nav>
      </div>
    </footer>
  );
}
