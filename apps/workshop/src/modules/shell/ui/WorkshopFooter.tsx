export function WorkshopFooter() {
  return (
    <footer className="c-workshop-footer">
      <div className="c-workshop-footer__inner">
        <div>
          <strong>DaoYuan Workshop</strong>
          <p>经审核、可验证、按版本发布的道渊 DLC 与 MOD。</p>
        </div>
        <nav aria-label="页脚导航">
          <a href="/">《道渊》Wiki</a>
          <a href="/workshop/api/registry/dymod-keys">签名公钥</a>
        </nav>
      </div>
    </footer>
  );
}
