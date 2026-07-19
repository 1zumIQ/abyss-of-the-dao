import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

export function WorkshopHeader() {
  return (
    <header className="c-workshop-header">
      <div className="c-workshop-header__inner">
        <Link className="c-workshop-brand" href="/workshop">
          <span className="c-workshop-brand__mark" aria-hidden="true">道</span>
          <span className="c-workshop-brand__copy">
            <strong>创意工坊</strong>
            <small>DaoYuan Workshop</small>
          </span>
        </Link>

        <nav className="c-workshop-header__nav" aria-label="Workshop 主导航">
          <Link href="/workshop">公开目录</Link>
          <a href="/workshop/configurations">我的配置</a>
          <a href="/">返回 Wiki</a>
          <Button asChild size="sm">
            <Link href={{ pathname: '/workshop/dashboard' }}>创作中心</Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}
