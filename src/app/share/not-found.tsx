import Link from 'next/link';
import { DEFAULT_VERSION_KEY } from '@/modules/catalog/versioning';
import { versionPath } from '@/modules/catalog/versioning';

export default function ShareNotFound() {
  return (
    <main className="l-app-shell">
      <div className="c-state-view c-state-view--error">
        <p>分享链接无效</p>
        <Link href={versionPath(DEFAULT_VERSION_KEY)}>返回默认版本</Link>
      </div>
    </main>
  );
}
